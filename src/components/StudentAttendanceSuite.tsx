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
  bulkUpdateStudents,
  getAttendanceMonthSummary,
  getLeaveRecord,
  getStudentIndexMeta,
  loadAttendanceSheetsForRange,
  makeMonthId,
  saveAttendanceSheet,
  saveStudentIndexMeta,
} from '../services/studentService';
import type {
  AcademicMasterPayload,
  AttendanceSheetDoc,
  AttendanceStatus,
  Institute,
  InstituteStats,
  LeaveApplication,
  StudentAttendanceTimeRule,
  StudentDeviceLogEntry,
  StudentRecord,
} from '../types/portal';

export type StudentAttendanceScreenMode =
  | 'att-time-day'
  | 'att-id-map'
  | 'att-blank-daily'
  | 'att-blank-exam'
  | 'att-rep-student'
  | 'att-rep-section'
  | 'att-rep-sheet'
  | 'att-rep-leave'
  | 'att-device-log';

interface StudentAttendanceSuiteProps {
  mode: StudentAttendanceScreenMode;
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  students: StudentRecord[];
  onStudentsUpdated: (allStudents: StudentRecord[], nextStats: InstituteStats) => void;
  onAttendanceSaved: (date: string) => Promise<void> | void;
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

function daysInMonth(monthStr: string): number {
  const [y, m] = monthStr.split('-').map((n) => Number.parseInt(n, 10));
  if (!y || !m) return 31;
  return new Date(y, m, 0).getDate();
}

function sortByRoll(a: StudentRecord, b: StudentRecord): number {
  const rA = Number(a.roll);
  const rB = Number(b.roll);
  if (!Number.isNaN(rA) && !Number.isNaN(rB) && rA !== rB) return rA - rB;
  return a.name.localeCompare(b.name);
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

function resolveDayName(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return 'All Days';
  return DAYS_OF_WEEK[d.getDay() + 1] || 'All Days';
}

export const StudentAttendanceSuite: React.FC<StudentAttendanceSuiteProps> = ({
  mode,
  institute,
  currentUid,
  canEdit,
  masterConfig,
  students,
  onStudentsUpdated,
  onAttendanceSaved,
}) => {
  const { tx } = useLanguage();
  const defaultYear = masterConfig.activeYear || masterConfig.academicYears[0] || '2026';

  // Common academic filters
  const [fYear, setFYear] = useState(defaultYear);
  const [fDept, setFDept] = useState(masterConfig.departments[0] || 'School');
  const [fClass, setFClass] = useState(masterConfig.classes[0] || 'Six');
  const [fShift, setFShift] = useState(masterConfig.shifts[0] || 'Day');
  const [fSection, setFSection] = useState(masterConfig.sections[0] || 'A');
  const [search, setSearch] = useState('');

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  // 1) Time Rules state (`att-time-day`)
  const [timeRules, setTimeRules] = useState<StudentAttendanceTimeRule[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [newRuleShift, setNewRuleShift] = useState(masterConfig.shifts[0] || 'Day');
  const [newRuleDay, setNewRuleDay] = useState('All Days');
  const [newInTime, setNewInTime] = useState('09:00');
  const [newLateAfter, setNewLateAfter] = useState('09:15');
  const [newOutTime, setNewOutTime] = useState('15:00');
  const [newAbsentAfter, setNewAbsentAfter] = useState('10:30');

  // 2) Device ID mapping drafts (`att-id-map`)
  const [deviceDrafts, setDeviceDrafts] = useState<Record<string, string>>({});

  // 3) Blank Sheets state (`att-blank-daily`, `att-blank-exam`)
  const [blankMonth, setBlankMonth] = useState(getCurrentMonthStr);
  const [blankWithStudents, setBlankWithStudents] = useState(true);
  const [blankRowCount, setBlankRowCount] = useState('30');
  const [examTitle, setExamTitle] = useState('Half-Yearly Examination');
  const [examSubject, setExamSubject] = useState('English 1st Paper');
  const [examDate, setExamDate] = useState(getTodayStr);
  const [examRoom, setExamRoom] = useState('Room-101');

  // 4) Attendance Reports state (`att-rep-student`, `att-rep-section`, `att-rep-sheet`)
  const [repMonth, setRepMonth] = useState(getCurrentMonthStr);
  const [repAttMode, setRepAttMode] = useState<'daily' | 'exam'>('daily');
  const [repDateFrom, setRepDateFrom] = useState('');
  const [repDateTo, setRepDateTo] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [loadedSheets, setLoadedSheets] = useState<AttendanceSheetDoc[]>([]);
  const [loadingSheets, setLoadingSheets] = useState(false);

  // 5) Leave Report state (`att-rep-leave`)
  const [leaveYear, setLeaveYear] = useState(defaultYear);
  const [leaveStatus, setLeaveStatus] = useState<'ALL' | 'approved' | 'pending' | 'rejected'>('ALL');
  const [leaveApps, setLeaveApps] = useState<LeaveApplication[]>([]);
  const [loadingLeave, setLoadingLeave] = useState(false);

  // 6) Device Log state (`att-device-log`)
  const [deviceLogs, setDeviceLogs] = useState<StudentDeviceLogEntry[]>([]);
  const [logDateFilter, setLogDateFilter] = useState(getTodayStr);
  const [logStatusFilter, setLogStatusFilter] = useState<'ALL' | 'present' | 'late' | 'unmapped'>('ALL');
  const [manualPunchDate, setManualPunchDate] = useState(getTodayStr);
  const [manualPunchTime, setManualPunchTime] = useState('08:55');
  const [manualDeviceUserId, setManualDeviceUserId] = useState('');
  const [manualPunchType, setManualPunchType] = useState<'IN' | 'OUT'>('IN');
  const [manualDeviceName, setManualDeviceName] = useState('Main Gate RFID');
  const [syncingLogs, setSyncingLogs] = useState(false);

  useEffect(() => {
    setFeedback(null);
    setDeviceDrafts({});
  }, [mode]);

  // Load studentIndex meta for time rules & device logs
  useEffect(() => {
    if (mode !== 'att-time-day' && mode !== 'att-device-log') return;
    let cancelled = false;
    async function load() {
      setLoadingMeta(true);
      try {
        const meta = await getStudentIndexMeta(institute.id);
        if (!cancelled) {
          setTimeRules(meta.attendanceTimeRules || []);
          setDeviceLogs(meta.deviceLogs || []);
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Unable to load attendance settings.',
          });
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

  // Load attendance sheets for student/section/matrix reports
  useEffect(() => {
    if (mode !== 'att-rep-student' && mode !== 'att-rep-section' && mode !== 'att-rep-sheet') {
      return;
    }
    let cancelled = false;
    async function load() {
      setLoadingSheets(true);
      try {
        const monthId = makeMonthId(`${repMonth}-01`);
        const sumDoc = await getAttendanceMonthSummary(institute.id, monthId);
        if (!sumDoc?.sheetIndex) {
          if (!cancelled) setLoadedSheets([]);
          return;
        }
        const entries = Object.values(sumDoc.sheetIndex).filter((e) => {
          if (e.mode !== repAttMode) return false;
          if (e.department !== fDept || e.className !== fClass || e.shift !== fShift || e.section !== fSection) {
            return false;
          }
          if (repDateFrom && e.date < repDateFrom) return false;
          if (repDateTo && e.date > repDateTo) return false;
          return true;
        });
        const sheets = await loadAttendanceSheetsForRange(
          institute.id,
          entries.map((e) => e.sheetId)
        );
        sheets.sort((a, b) => a.date.localeCompare(b.date));
        if (!cancelled) setLoadedSheets(sheets);
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Unable to load attendance sheets.',
          });
        }
      } finally {
        if (!cancelled) setLoadingSheets(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [institute.id, mode, repMonth, repAttMode, fDept, fClass, fShift, fSection, repDateFrom, repDateTo]);

  // Load leave applications for leave info report
  useEffect(() => {
    if (mode !== 'att-rep-leave') return;
    let cancelled = false;
    async function load() {
      setLoadingLeave(true);
      try {
        const docItem = await getLeaveRecord(institute.id, leaveYear);
        if (!cancelled) setLeaveApps(docItem.applications || []);
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Unable to load leave records.',
          });
        }
      } finally {
        if (!cancelled) setLoadingLeave(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [institute.id, mode, leaveYear]);

  const activeStudents = useMemo(
    () => students.filter((s) => s.status === 'active').sort(sortByRoll),
    [students]
  );

  const sectionStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeStudents.filter((s) => {
      if (s.academicYear !== fYear) return false;
      if (s.department !== fDept) return false;
      if (s.className !== fClass) return false;
      if (s.shift !== fShift) return false;
      if (s.section !== fSection) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.studentCode.toLowerCase().includes(q) ||
        s.roll.toLowerCase().includes(q) ||
        (s.deviceId || '').toLowerCase().includes(q)
      );
    });
  }, [activeStudents, fYear, fDept, fClass, fShift, fSection, search]);

  useEffect(() => {
    if (mode === 'att-rep-student') {
      if (!selectedStudentId || !sectionStudents.some((s) => s.id === selectedStudentId)) {
        setSelectedStudentId(sectionStudents[0]?.id || '');
      }
    }
  }, [mode, sectionStudents, selectedStudentId]);

  // Helpers for Time Rules
  const handleAddRule = async () => {
    if (!canEdit) return;
    const rule: StudentAttendanceTimeRule = {
      id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      shift: newRuleShift,
      dayOfWeek: newRuleDay,
      inTime: newInTime,
      lateAfter: newLateAfter,
      outTime: newOutTime,
      absentAfter: newAbsentAfter,
      active: true,
    };
    const next = [...timeRules, rule];
    setSaving(true);
    setFeedback(null);
    try {
      await saveStudentIndexMeta(institute.id, currentUid, { attendanceTimeRules: next });
      setTimeRules(next);
      setFeedback({
        type: 'success',
        text: tx('Attendance time rule saved.', 'হাজিরা সময়সূচি সংরক্ষিত হয়েছে।'),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save rule.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRule = async (id: string) => {
    if (!canEdit) return;
    const next = timeRules.map((r) => (r.id === id ? { ...r, active: !r.active } : r));
    setSaving(true);
    try {
      await saveStudentIndexMeta(institute.id, currentUid, { attendanceTimeRules: next });
      setTimeRules(next);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRule = async (id: string) => {
    if (!canEdit) return;
    const next = timeRules.filter((r) => r.id !== id);
    setSaving(true);
    try {
      await saveStudentIndexMeta(institute.id, currentUid, { attendanceTimeRules: next });
      setTimeRules(next);
      setFeedback({
        type: 'success',
        text: tx('Rule deleted.', 'নিয়মটি মুছে ফেলা হয়েছে।'),
      });
    } finally {
      setSaving(false);
    }
  };

  // Helpers for Device ID Mapping
  const handleAutoFillDeviceIds = () => {
    const next: Record<string, string> = { ...deviceDrafts };
    sectionStudents.forEach((s) => {
      if (!s.deviceId && !next[s.id]) {
        next[s.id] = s.studentCode;
      }
    });
    setDeviceDrafts(next);
  };

  const handleSaveDeviceMappings = async () => {
    if (!canEdit) return;
    const entries = Object.entries(deviceDrafts);
    if (!entries.length) return;
    setSaving(true);
    setFeedback(null);
    try {
      const updates = entries.map(([id, deviceId]) => ({
        id,
        patch: { deviceId: deviceId.trim() },
      }));
      const { allStudents, nextStats } = await bulkUpdateStudents(institute, currentUid, updates);
      onStudentsUpdated(allStudents, nextStats);
      setDeviceDrafts({});
      setFeedback({
        type: 'success',
        text: tx(
          `Saved device IDs for ${updates.length} student(s).`,
          `${updates.length} জন শিক্ষার্থীর ডিভাইস আইডি সংরক্ষিত হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save device mappings.',
      });
    } finally {
      setSaving(false);
    }
  };

  // Helpers for Device Logs
  const evaluatePunch = (
    date: string,
    time: string,
    deviceUserId: string,
    punchType: 'IN' | 'OUT',
    deviceName: string
  ): StudentDeviceLogEntry => {
    const cleanId = deviceUserId.trim().toLowerCase();
    const matched = activeStudents.find(
      (s) =>
        (s.deviceId && s.deviceId.trim().toLowerCase() === cleanId) ||
        s.studentCode.trim().toLowerCase() === cleanId
    );
    let status: 'present' | 'late' | 'unmapped' = 'unmapped';
    if (matched) {
      const dayName = resolveDayName(date);
      const rule =
        timeRules.find((r) => r.active && r.shift === matched.shift && r.dayOfWeek === dayName) ||
        timeRules.find((r) => r.active && r.shift === matched.shift && r.dayOfWeek === 'All Days');
      if (punchType === 'IN' && rule && time > rule.lateAfter) {
        status = 'late';
      } else {
        status = 'present';
      }
    }
    return {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      date,
      time,
      deviceUserId: deviceUserId.trim(),
      ...(matched
        ? {
            studentId: matched.id,
            studentCode: matched.studentCode,
            studentName: matched.name,
            className: matched.className,
            section: matched.section,
          }
        : {}),
      punchType,
      deviceName: deviceName.trim() || 'Biometric Device',
      status,
    };
  };

  const handleAddManualPunch = async () => {
    if (!canEdit || !manualDeviceUserId.trim()) return;
    const entry = evaluatePunch(
      manualPunchDate,
      manualPunchTime,
      manualDeviceUserId,
      manualPunchType,
      manualDeviceName
    );
    const next = [entry, ...deviceLogs].slice(0, 500);
    setSaving(true);
    setFeedback(null);
    try {
      await saveStudentIndexMeta(institute.id, currentUid, { deviceLogs: next });
      setDeviceLogs(next);
      setManualDeviceUserId('');
      setLogDateFilter(manualPunchDate);
      setFeedback({
        type: 'success',
        text: entry.studentId
          ? tx(
              `Punch recorded for ${entry.studentName} (${entry.status.toUpperCase()}).`,
              `${entry.studentName}-এর পাঞ্চ সংরক্ষিত হয়েছে (${entry.status.toUpperCase()})।`
            )
          : tx(
              'Punch recorded as unmapped. Map this Device ID under ID Mapping.',
              'পাঞ্চ সংরক্ষিত হয়েছে (আনম্যাপড)। ID Mapping থেকে ডিভাইস আইডি যুক্ত করুন।'
            ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save punch log.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleImportDeviceCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !canEdit) return;
    const text = await file.text();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const parsed: StudentDeviceLogEntry[] = [];
    for (let i = 0; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      if (i === 0 && cols[0].toLowerCase() === 'date') continue;
      if (cols.length < 3) continue;
      const [date, time, devUid, pTypeRaw, devName] = cols;
      const pType: 'IN' | 'OUT' = pTypeRaw?.toUpperCase() === 'OUT' ? 'OUT' : 'IN';
      parsed.push(evaluatePunch(date, time, devUid, pType, devName || 'CSV Import'));
    }
    e.target.value = '';
    if (!parsed.length) {
      setFeedback({
        type: 'error',
        text: tx(
          'No valid rows found. Expected format: date,time,deviceUserId,punchType,deviceName',
          'সঠিক সারি পাওয়া যায়নি। ফরম্যাট: date,time,deviceUserId,punchType,deviceName'
        ),
      });
      return;
    }
    const next = [...parsed, ...deviceLogs].slice(0, 500);
    setSaving(true);
    try {
      await saveStudentIndexMeta(institute.id, currentUid, { deviceLogs: next });
      setDeviceLogs(next);
      setFeedback({
        type: 'success',
        text: tx(
          `Imported ${parsed.length} punch log(s).`,
          `${parsed.length}টি ডিভাইস পাঞ্চ লগ ইমপোর্ট হয়েছে।`
        ),
      });
    } finally {
      setSaving(false);
    }
  };

  const filteredDeviceLogs = useMemo(() => {
    return deviceLogs.filter((l) => {
      if (logDateFilter && l.date !== logDateFilter) return false;
      if (logStatusFilter !== 'ALL' && l.status !== logStatusFilter) return false;
      return true;
    });
  }, [deviceLogs, logDateFilter, logStatusFilter]);

  const handleSyncLogsToDailyAttendance = async () => {
    if (!canEdit || !logDateFilter) return;
    const matched = deviceLogs.filter(
      (l) => l.date === logDateFilter && l.studentId && l.punchType === 'IN'
    );
    if (!matched.length) {
      setFeedback({
        type: 'error',
        text: tx(
          'No mapped IN punch logs found for the selected date.',
          'নির্বাচিত তারিখে কোনো ম্যাপড IN পাঞ্চ লগ পাওয়া যায়নি।'
        ),
      });
      return;
    }

    const stuById = new Map(activeStudents.map((s) => [s.id, s]));
    const bySection = new Map<
      string,
      {
        meta: { academicYear: string; department: string; className: string; shift: string; section: string };
        statusByStu: Map<string, AttendanceStatus>;
      }
    >();

    for (const log of matched) {
      const stu = stuById.get(log.studentId!);
      if (!stu) continue;
      const key = `${stu.academicYear}|||${stu.department}|||${stu.className}|||${stu.shift}|||${stu.section}`;
      if (!bySection.has(key)) {
        bySection.set(key, {
          meta: {
            academicYear: stu.academicYear,
            department: stu.department,
            className: stu.className,
            shift: stu.shift,
            section: stu.section,
          },
          statusByStu: new Map(),
        });
      }
      const bucket = bySection.get(key)!;
      const prev = bucket.statusByStu.get(stu.id);
      const nextSt: AttendanceStatus = log.status === 'late' ? 'late' : 'present';
      if (!prev || prev === 'late') bucket.statusByStu.set(stu.id, nextSt);
    }

    setSyncingLogs(true);
    setFeedback(null);
    try {
      let syncedSections = 0;
      for (const bucket of bySection.values()) {
        const classList = activeStudents.filter(
          (s) =>
            s.academicYear === bucket.meta.academicYear &&
            s.department === bucket.meta.department &&
            s.className === bucket.meta.className &&
            s.shift === bucket.meta.shift &&
            s.section === bucket.meta.section
        );
        const records: Record<string, AttendanceStatus> = {};
        for (const s of classList) {
          records[s.id] = bucket.statusByStu.get(s.id) || 'absent';
        }
        await saveAttendanceSheet(institute.id, currentUid, {
          date: logDateFilter,
          attendanceMode: 'daily',
          ...bucket.meta,
          records,
        });
        syncedSections += 1;
      }
      await onAttendanceSaved(logDateFilter);
      setFeedback({
        type: 'success',
        text: tx(
          `Synced device logs to daily attendance for ${syncedSections} section(s) on ${logDateFilter}.`,
          `${logDateFilter} তারিখের ${syncedSections}টি শাখার দৈনিক হাজিরায় ডিভাইস লগ সিঙ্ক হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Sync failed.',
      });
    } finally {
      setSyncingLogs(false);
    }
  };

  // Filtered Leave Applications for Report
  const filteredLeaveApps = useMemo(() => {
    return leaveApps.filter((a) => {
      if (leaveStatus !== 'ALL' && a.status !== leaveStatus) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        if (
          !a.studentName.toLowerCase().includes(q) &&
          !a.studentCode.toLowerCase().includes(q) &&
          !a.className.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [leaveApps, leaveStatus, search]);

  const headerMeta: Record<StudentAttendanceScreenMode, { title: string; subtitle: string }> = {
    'att-time-day': {
      title: tx('Day Wise Attendance Time Setup', 'দৈনিক হাজিরা সময়সূচি সেটআপ'),
      subtitle: tx(
        'Configure shift-wise In-Time, Late-After, Out-Time, and Absent-After thresholds for student attendance.',
        'শিফট অনুযায়ী প্রবেশ, বিলম্ব, প্রস্থান ও অনুপস্থিতির সময়সীমা নির্ধারণ করুন।'
      ),
    },
    'att-id-map': {
      title: tx('Student Device Mapping', 'শিক্ষার্থী ডিভাইস আইডি ম্যাপিং'),
      subtitle: tx(
        'Link biometric fingerprint or RFID card user IDs to student profiles for automatic log sync.',
        'অটো হাজিরা সিঙ্কের জন্য বায়োমেট্রিক বা RFID কার্ড আইডি শিক্ষার্থীর সাথে যুক্ত করুন।'
      ),
    },
    'att-blank-daily': {
      title: tx('Attendance blank sheet report', 'দৈনিক হাজিরা খালি শিট'),
      subtitle: tx(
        'Printable monthly register grid (Days 1–31) with enrolled student names or blank lines.',
        'প্রিন্টযোগ্য মাসিক হাজিরা রেজিস্টার (১–৩১ তারিখ)।'
      ),
    },
    'att-blank-exam': {
      title: tx('Exam Attendance Blank Sheet', 'পরীক্ষার হাজিরা খালি শিট'),
      subtitle: tx(
        'Printable exam hall signature sheet with Roll, Student ID, Answer Script No, and Invigilator sign.',
        'রোল, আইডি, খাতা নম্বর ও স্বাক্ষরের ঘরসহ প্রিন্টযোগ্য পরীক্ষার হাজিরা শিট।'
      ),
    },
    'att-rep-student': {
      title: tx('Student Wise Attendance Report Date Wise', 'শিক্ষার্থীভিত্তিক তারিখ অনুযায়ী হাজিরা'),
      subtitle: tx(
        'Inspect day-by-day Present, Absent, Late, and Leave records for an individual student.',
        'একজন শিক্ষার্থীর তারিখভিত্তিক উপস্থিতি, অনুপস্থিতি, বিলম্ব ও ছুটির পূর্ণ বিবরণ।'
      ),
    },
    'att-rep-section': {
      title: tx('Section Wise Attendance Report Date Wise', 'শাখাভিত্তিক হাজিরা রিপোর্ট'),
      subtitle: tx(
        'Aggregated attendance counts and percentages for every student in a class and section.',
        'নির্বাচিত শ্রেণি ও শাখার সকল শিক্ষার্থীর উপস্থিতি সংখ্যা ও শতকরা হার।'
      ),
    },
    'att-rep-sheet': {
      title: tx('Attendance Sheet', 'মাসিক হাজিরা ম্যাট্রিক্স শিট'),
      subtitle: tx(
        'Full monthly matrix displaying P / A / L / Lv across all marked dates for a section.',
        'এক নজরে পুরো মাসের P / A / L / Lv হাজিরা ম্যাট্রিক্স।'
      ),
    },
    'att-rep-leave': {
      title: tx('Student Leave Info Report', 'শিক্ষার্থীর ছুটির তথ্য রিপোর্ট'),
      subtitle: tx(
        'Printable and CSV-exportable register of approved, pending, and rejected student leave applications.',
        'অনুমোদিত, অপেক্ষমাণ ও বাতিলকৃত ছুটির আবেদনের তালিকা।'
      ),
    },
    'att-device-log': {
      title: tx('Student Attendance Log', 'ডিভাইস ডেটা লগ'),
      subtitle: tx(
        'View, record, or import biometric/RFID punch logs and sync them directly to daily attendance sheets.',
        'বায়োমেট্রিক/RFID পাঞ্চ লগ দেখুন, CSV ইমপোর্ট করুন এবং দৈনিক হাজিরায় সিঙ্ক করুন।'
      ),
    },
  };

  const renderSectionFilterBar = (showMonth = false) => (
    <div className="bg-white border border-slate-200 rounded-xl p-4 print:hidden">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {showMonth && (
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {tx('Month', 'মাস')}
            </label>
            <input
              type="month"
              value={mode === 'att-blank-daily' ? blankMonth : repMonth}
              onChange={(e) =>
                mode === 'att-blank-daily'
                  ? setBlankMonth(e.target.value)
                  : setRepMonth(e.target.value)
              }
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none"
            />
          </div>
        )}
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            {tx('Year', 'শিক্ষাবর্ষ')}
          </label>
          <select
            value={fYear}
            onChange={(e) => setFYear(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none"
          >
            {masterConfig.academicYears.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            {tx('Department', 'বিভাগ')}
          </label>
          <select
            value={fDept}
            onChange={(e) => setFDept(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none"
          >
            {masterConfig.departments.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            {tx('Class', 'শ্রেণি')}
          </label>
          <select
            value={fClass}
            onChange={(e) => setFClass(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none"
          >
            {masterConfig.classes.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            {tx('Shift', 'শিফট')}
          </label>
          <select
            value={fShift}
            onChange={(e) => setFShift(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none"
          >
            {masterConfig.shifts.map((sh) => (
              <option key={sh} value={sh}>{sh}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            {tx('Section', 'শাখা')}
          </label>
          <select
            value={fSection}
            onChange={(e) => setFSection(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none"
          >
            {masterConfig.sections.map((sec) => (
              <option key={sec} value={sec}>{sec}</option>
            ))}
          </select>
        </div>
      </div>

      {(mode === 'att-rep-student' || mode === 'att-rep-section' || mode === 'att-rep-sheet') && (
        <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {tx('Type', 'ধরন')}
            </label>
            <select
              value={repAttMode}
              onChange={(e) => setRepAttMode(e.target.value as 'daily' | 'exam')}
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
            >
              <option value="daily">{tx('Day Wise', 'দৈনিক হাজিরা')}</option>
              <option value="exam">{tx('Exam Attendance', 'পরীক্ষার হাজিরা')}</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {tx('From Date', 'শুরুর তারিখ')}
            </label>
            <input
              type="date"
              value={repDateFrom}
              onChange={(e) => setRepDateFrom(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {tx('To Date', 'শেষ তারিখ')}
            </label>
            <input
              type="date"
              value={repDateTo}
              onChange={(e) => setRepDateTo(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
            />
          </div>
          {mode === 'att-rep-student' && (
            <div className="min-w-0 sm:min-w-[220px] flex-1 w-full">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                {tx('Select Student', 'শিক্ষার্থী নির্বাচন')}
              </label>
              <select
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              >
                {sectionStudents.length === 0 ? (
                  <option value="">{tx('No students in section', 'কোনো শিক্ষার্থী নেই')}</option>
                ) : (
                  sectionStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      #{s.roll} — {s.name} ({s.studentCode})
                    </option>
                  ))
                )}
              </select>
            </div>
          )}
        </div>
      )}
    </div>
  );

  // Student-wise report calculation
  const selectedStudent = sectionStudents.find((s) => s.id === selectedStudentId) || null;
  const studentWiseRows = useMemo(() => {
    if (!selectedStudent) return [];
    return loadedSheets.map((sh) => ({
      date: sh.date,
      status: sh.records[selectedStudent.id] || ('absent' as AttendanceStatus),
    }));
  }, [loadedSheets, selectedStudent]);

  const studentWiseCounts = useMemo(() => {
    const c = { present: 0, absent: 0, late: 0, leave: 0, total: studentWiseRows.length };
    for (const r of studentWiseRows) c[r.status] += 1;
    return c;
  }, [studentWiseRows]);

  // Section-wise report calculation
  const sectionWiseRows = useMemo(() => {
    return sectionStudents.map((s) => {
      let present = 0;
      let absent = 0;
      let late = 0;
      let leave = 0;
      for (const sh of loadedSheets) {
        const st = sh.records[s.id];
        if (st === 'present') present += 1;
        else if (st === 'absent') absent += 1;
        else if (st === 'late') late += 1;
        else if (st === 'leave') leave += 1;
      }
      const total = present + absent + late + leave;
      const pct = total > 0 ? Math.round(((present + late) / total) * 100) : 0;
      return { student: s, present, absent, late, leave, total, pct };
    });
  }, [sectionStudents, loadedSheets]);

  const isPrintable =
    mode === 'att-blank-daily' ||
    mode === 'att-blank-exam' ||
    mode === 'att-rep-student' ||
    mode === 'att-rep-section' ||
    mode === 'att-rep-sheet' ||
    mode === 'att-rep-leave';

  const handleExportCsv = () => {
    if (mode === 'att-rep-student' && selectedStudent) {
      downloadCsv(
        `student-attendance-${selectedStudent.studentCode}-${repMonth}.csv`,
        ['Date', 'Student ID', 'Roll', 'Name', 'Status'],
        studentWiseRows.map((r) => [
          r.date,
          selectedStudent.studentCode,
          selectedStudent.roll,
          selectedStudent.name,
          r.status,
        ])
      );
    } else if (mode === 'att-rep-section') {
      downloadCsv(
        `section-attendance-${fClass}-${fSection}-${repMonth}.csv`,
        ['Roll', 'Student ID', 'Name', 'Present', 'Late', 'Leave', 'Absent', 'Total Days', 'Attendance %'],
        sectionWiseRows.map((r) => [
          r.student.roll,
          r.student.studentCode,
          r.student.name,
          r.present,
          r.late,
          r.leave,
          r.absent,
          r.total,
          `${r.pct}%`,
        ])
      );
    } else if (mode === 'att-rep-leave') {
      downloadCsv(
        `student-leave-report-${leaveYear}.csv`,
        ['Student ID', 'Name', 'Class', 'Section', 'Leave Type', 'From', 'To', 'Reason', 'Status'],
        filteredLeaveApps.map((a) => [
          a.studentCode,
          a.studentName,
          a.className,
          a.section,
          a.leaveType,
          a.fromDate,
          a.toDate,
          a.reason,
          a.status,
        ])
      );
    }
  };

  const statusBadge = (st: AttendanceStatus) => {
    if (st === 'present')
      return <span className="font-bold text-emerald-700">P</span>;
    if (st === 'late')
      return <span className="font-bold text-amber-600">L</span>;
    if (st === 'leave')
      return <span className="font-bold text-[#2563eb]">Lv</span>;
    return <span className="font-bold text-rose-600">A</span>;
  };

  const monthDays = Array.from({ length: daysInMonth(blankMonth) }, (_, i) => i + 1);
  const blankRowsList = blankWithStudents
    ? sectionStudents.map((s, idx) => ({
        sl: idx + 1,
        roll: s.roll,
        code: s.studentCode,
        name: s.name,
      }))
    : Array.from({ length: Math.min(80, Math.max(5, Number.parseInt(blankRowCount, 10) || 30)) }, (_, i) => ({
        sl: i + 1,
        roll: '',
        code: '',
        name: '',
      }));

  return (
    <div className="space-y-4">
      {/* Top Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h2 className="text-base font-bold text-slate-900">{headerMeta[mode].title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{headerMeta[mode].subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {mode === 'att-id-map' && (
            <>
              <button
                type="button"
                disabled={!canEdit || sectionStudents.length === 0}
                onClick={handleAutoFillDeviceIds}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#1d4ed8] bg-blue-50 border border-blue-200 hover:bg-blue-100/70 disabled:opacity-40 rounded-lg"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{tx('Auto-Fill from Student ID', 'আইডি থেকে অটো-ফিল')}</span>
              </button>
              <button
                type="button"
                disabled={!canEdit || Object.keys(deviceDrafts).length === 0 || saving}
                onClick={() => void handleSaveDeviceMappings()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-50 rounded-lg"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {saving
                    ? tx('Saving...', 'সংরক্ষণ হচ্ছে...')
                    : tx(
                        `Save Mapped IDs (${Object.keys(deviceDrafts).length})`,
                        `ম্যাপিং সেভ (${Object.keys(deviceDrafts).length})`
                      )}
                </span>
              </button>
            </>
          )}
          {(mode === 'att-rep-student' || mode === 'att-rep-section' || mode === 'att-rep-leave') && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{tx('Export CSV', 'CSV ডাউনলোড')}</span>
            </button>
          )}
          {isPrintable && (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{tx('Print', 'প্রিন্ট করুন')}</span>
            </button>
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

      {/* ============ 1. DAY WISE ATTENDANCE TIME SETUP ============ */}
      {mode === 'att-time-day' && (
        <div className="space-y-4">
          {canEdit && (
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs font-bold text-slate-900 mb-3 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-[#2563eb]" />
                <span>{tx('Add Attendance Time Rule', 'নতুন হাজিরা সময়সূচি যোগ করুন')}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5 items-end">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {tx('Shift', 'শিফট')}
                  </label>
                  <select
                    value={newRuleShift}
                    onChange={(e) => setNewRuleShift(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    {masterConfig.shifts.map((sh) => (
                      <option key={sh} value={sh}>{sh}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {tx('Day', 'বার')}
                  </label>
                  <select
                    value={newRuleDay}
                    onChange={(e) => setNewRuleDay(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    {DAYS_OF_WEEK.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {tx('In Time', 'প্রবেশ')}
                  </label>
                  <input
                    type="time"
                    value={newInTime}
                    onChange={(e) => setNewInTime(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {tx('Late After', 'বিলম্ব শুরু')}
                  </label>
                  <input
                    type="time"
                    value={newLateAfter}
                    onChange={(e) => setNewLateAfter(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {tx('Out Time', 'প্রস্থান')}
                  </label>
                  <input
                    type="time"
                    value={newOutTime}
                    onChange={(e) => setNewOutTime(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {tx('Absent After', 'অনুপস্থিত শুরু')}
                  </label>
                  <input
                    type="time"
                    value={newAbsentAfter}
                    onChange={(e) => setNewAbsentAfter(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono-num"
                  />
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleAddRule()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-50 rounded-lg h-[32px]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tx('Add Rule', 'যোগ করুন')}</span>
                </button>
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {loadingMeta ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <RefreshCw className="w-4 h-4 animate-spin inline mr-2 text-[#2563eb]" />
                {tx('Loading rules...', 'লোড হচ্ছে...')}
              </div>
            ) : timeRules.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                {tx(
                  'No time rules configured yet. Add a shift schedule above to enable automatic Present/Late detection.',
                  'এখনো কোনো সময়সূচি নির্ধারণ করা হয়নি। উপরে নতুন নিয়ম যোগ করুন।'
                )}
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
                            <button
                              type="button"
                              onClick={() => void handleDeleteRule(r.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 rounded"
                              aria-label="Delete rule"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 text-[11px] bg-slate-50 rounded-lg p-2 font-mono-num">
                        <div>{tx('In', 'প্রবেশ')}: <strong className="text-slate-800">{r.inTime}</strong></div>
                        <div>{tx('Late', 'বিলম্ব')}: <strong className="text-amber-700">{r.lateAfter}</strong></div>
                        <div>{tx('Out', 'প্রস্থান')}: <strong className="text-slate-800">{r.outTime}</strong></div>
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
                        <th className="px-4 py-2.5">{tx('Day of Week', 'বার')}</th>
                        <th className="px-4 py-2.5">{tx('In Time', 'প্রবেশ')}</th>
                        <th className="px-4 py-2.5">{tx('Late After', 'বিলম্ব')}</th>
                        <th className="px-4 py-2.5">{tx('Out Time', 'প্রস্থান')}</th>
                        <th className="px-4 py-2.5">{tx('Absent After', 'অনুপস্থিত')}</th>
                        <th className="px-4 py-2.5">{tx('Status', 'স্ট্যাটাস')}</th>
                        {canEdit && <th className="px-4 py-2.5 text-right">{tx('Actions', 'অ্যাকশন')}</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {timeRules.map((r) => (
                        <tr key={r.id} className="hover:bg-slate-50/60">
                          <td className="px-4 py-2.5 font-semibold text-slate-900">{r.shift}</td>
                          <td className="px-4 py-2.5 text-slate-700">{r.dayOfWeek}</td>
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
                              <button
                                type="button"
                                onClick={() => void handleDeleteRule(r.id)}
                                className="p-1 text-slate-400 hover:text-rose-600 rounded"
                                aria-label="Delete rule"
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

      {/* ============ 2. STUDENT DEVICE ID MAPPING ============ */}
      {mode === 'att-id-map' && (
        <>
          {renderSectionFilterBar(false)}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-0 sm:max-w-[16rem]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={tx('Search student or device ID...', 'নাম বা ডিভাইস আইডি খুঁজুন...')}
                  className="w-full pl-7 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none"
                />
              </div>
              <div className="text-xs text-slate-500 tabular-nums shrink-0">
                {tx('Mapped:', 'ম্যাপড:')}{' '}
                <strong className="text-slate-900">
                  {sectionStudents.filter((s) => (deviceDrafts[s.id] ?? s.deviceId ?? '').trim()).length}
                </strong>{' '}
                / {sectionStudents.length}
              </div>
            </div>
            {sectionStudents.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                {tx('No active students in this section.', 'এই শাখায় কোনো সক্রিয় শিক্ষার্থী নেই।')}
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-200">
                  {sectionStudents.map((s) => {
                    const val = s.id in deviceDrafts ? deviceDrafts[s.id] : s.deviceId || '';
                    return (
                      <div
                        key={s.id}
                        className={`p-3.5 space-y-2 text-xs ${s.id in deviceDrafts ? 'bg-blue-50/40' : ''}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">{s.name}</span>
                          <span className="font-mono-num text-[11px] text-slate-500">
                            {tx('Roll', 'রোল')} {s.roll} · {s.studentCode}
                          </span>
                        </div>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={val}
                          onChange={(e) =>
                            setDeviceDrafts((prev) => ({ ...prev, [s.id]: e.target.value }))
                          }
                          placeholder={tx('e.g. 10045 or card hex', 'যেমন: 10045')}
                          className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white font-mono-num focus:border-[#2563eb] focus:outline-none"
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">{tx('Roll', 'রোল')}</th>
                        <th className="px-4 py-2.5">{tx('Student ID', 'শিক্ষার্থী আইডি')}</th>
                        <th className="px-4 py-2.5">{tx('Student Name', 'নাম')}</th>
                        <th className="px-4 py-2.5 min-w-[240px]">
                          {tx('RFID / Biometric Device ID', 'RFID / বায়োমেট্রিক ডিভাইস আইডি')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sectionStudents.map((s) => {
                        const val = s.id in deviceDrafts ? deviceDrafts[s.id] : s.deviceId || '';
                        return (
                          <tr
                            key={s.id}
                            className={s.id in deviceDrafts ? 'bg-blue-50/40' : 'hover:bg-slate-50/60'}
                          >
                            <td className="px-4 py-2 font-mono-num font-semibold text-slate-700">{s.roll}</td>
                            <td className="px-4 py-2 font-mono-num text-slate-500">{s.studentCode}</td>
                            <td className="px-4 py-2 font-semibold text-slate-900">{s.name}</td>
                            <td className="px-4 py-1.5">
                              <input
                                type="text"
                                disabled={!canEdit}
                                value={val}
                                onChange={(e) =>
                                  setDeviceDrafts((prev) => ({ ...prev, [s.id]: e.target.value }))
                                }
                                placeholder={tx('e.g. 10045 or card hex', 'যেমন: 10045')}
                                className="w-full max-w-[240px] px-2.5 py-1 border border-slate-200 rounded bg-white font-mono-num focus:border-[#2563eb] focus:outline-none"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </>
      )}

      {/* ============ 3. DAILY ATTENDANCE BLANK SHEET ============ */}
      {mode === 'att-blank-daily' && (
        <>
          {renderSectionFilterBar(true)}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center gap-4 text-xs print:hidden">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                checked={blankWithStudents}
                onChange={() => setBlankWithStudents(true)}
              />
              <span>{tx('Pre-fill with enrolled student list', 'ভর্তিকৃত শিক্ষার্থীর নামসহ')}</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                checked={!blankWithStudents}
                onChange={() => setBlankWithStudents(false)}
              />
              <span>{tx('Empty blank rows', 'সম্পূর্ণ খালি সারি')}</span>
            </label>
            {!blankWithStudents && (
              <div className="inline-flex items-center gap-1.5">
                <span className="text-slate-500">{tx('Rows:', 'সারি:')}</span>
                <input
                  type="text" inputMode="decimal" data-en-num="dec" lang="en"
                  min={5}
                  max={80}
                  value={blankRowCount}
                  onChange={(e) => setBlankRowCount(e.target.value)}
                  className="w-16 px-2 py-1 border border-slate-200 rounded font-mono-num"
                />
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 overflow-x-auto">
            <div className="text-center mb-3 pb-2 border-b border-slate-200">
              <div className="text-base font-bold text-slate-900">{institute.name}</div>
              <div className="text-xs font-semibold text-slate-700">
                {tx('Monthly Attendance Register (Blank Sheet)', 'মাসিক হাজিরা রেজিস্টার (খালি শিট)')} — {blankMonth}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {fYear} · {fDept} · {tx('Class', 'শ্রেণি')}: {fClass} · {tx('Shift', 'শিফট')}: {fShift} ·{' '}
                {tx('Section', 'শাখা')}: {fSection}
              </div>
            </div>
            <table className="w-full text-[10px] border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100 text-slate-700">
                  <th className="border border-slate-300 px-1 py-1 w-8">Roll</th>
                  <th className="border border-slate-300 px-1.5 py-1 text-left min-w-[120px]">Student Name</th>
                  {monthDays.map((d) => (
                    <th key={d} className="border border-slate-300 px-0.5 py-1 w-5 text-center font-mono-num">
                      {d}
                    </th>
                  ))}
                  <th className="border border-slate-300 px-1 py-1 w-8 text-center">Tot</th>
                </tr>
              </thead>
              <tbody>
                {blankRowsList.length === 0 ? (
                  <tr>
                    <td colSpan={monthDays.length + 3} className="text-center py-6 text-slate-400">
                      {tx('No students in this section. Switch to "Empty blank rows" to print a blank form.', 'এই শাখায় শিক্ষার্থী নেই। খালি সারি নির্বাচন করুন।')}
                    </td>
                  </tr>
                ) : (
                  blankRowsList.map((r) => (
                    <tr key={r.sl} className="h-6">
                      <td className="border border-slate-300 px-1 text-center font-mono-num">{r.roll}</td>
                      <td className="border border-slate-300 px-1.5 truncate max-w-[140px]">{r.name}</td>
                      {monthDays.map((d) => (
                        <td key={d} className="border border-slate-300" />
                      ))}
                      <td className="border border-slate-300" />
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <div className="mt-8 flex items-center justify-between text-[11px] text-slate-600 px-4">
              <div className="border-t border-slate-400 pt-1 px-4">{tx('Class Teacher Signature', 'শ্রেণি শিক্ষকের স্বাক্ষর')}</div>
              <div className="border-t border-slate-400 pt-1 px-4">{tx('Head / Principal Signature', 'প্রধান শিক্ষকের স্বাক্ষর')}</div>
            </div>
          </div>
        </>
      )}

      {/* ============ 4. EXAM ATTENDANCE BLANK SHEET ============ */}
      {mode === 'att-blank-exam' && (
        <>
          {renderSectionFilterBar(false)}
          <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-2.5 print:hidden">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                {tx('Exam Name', 'পরীক্ষার নাম')}
              </label>
              <input
                type="text"
                value={examTitle}
                onChange={(e) => setExamTitle(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                {tx('Subject', 'বিষয়')}
              </label>
              <input
                type="text"
                value={examSubject}
                onChange={(e) => setExamSubject(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                {tx('Exam Date', 'তারিখ')}
              </label>
              <input
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                {tx('Room / Hall', 'কক্ষ নং')}
              </label>
              <input
                type="text"
                value={examRoom}
                onChange={(e) => setExamRoom(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 overflow-x-auto">
            <div className="text-center mb-4 pb-3 border-b border-slate-200">
              <div className="text-lg font-bold text-slate-900">{institute.name}</div>
              <div className="text-xs font-bold text-slate-800 mt-0.5">{examTitle} — {tx('Attendance Sheet', 'হাজিরা শিট')}</div>
              <div className="text-[11px] text-slate-600 mt-1">
                {tx('Class', 'শ্রেণি')}: {fClass} ({fSection}) · {tx('Shift', 'শিফট')}: {fShift} ·{' '}
                {tx('Subject', 'বিষয়')}: {examSubject} · {tx('Date', 'তারিখ')}: {examDate} ·{' '}
                {tx('Room', 'কক্ষ')}: {examRoom}
              </div>
            </div>
            <table className="w-full text-xs border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100 text-slate-700 text-[11px]">
                  <th className="border border-slate-300 px-2 py-2 w-10">#</th>
                  <th className="border border-slate-300 px-2 py-2 w-16">{tx('Roll', 'রোল')}</th>
                  <th className="border border-slate-300 px-2 py-2 w-28">{tx('Student ID', 'আইডি')}</th>
                  <th className="border border-slate-300 px-2 py-2 text-left">{tx('Student Name', 'শিক্ষার্থীর নাম')}</th>
                  <th className="border border-slate-300 px-2 py-2 w-32">{tx('Script / Booklet No', 'খাতা নং')}</th>
                  <th className="border border-slate-300 px-2 py-2 w-36">{tx('Student Signature', 'শিক্ষার্থীর স্বাক্ষর')}</th>
                  <th className="border border-slate-300 px-2 py-2 w-20">{tx('Status', 'P / A')}</th>
                </tr>
              </thead>
              <tbody>
                {(sectionStudents.length > 0 ? sectionStudents : Array.from({ length: 20 }, () => null)).map(
                  (s, idx) => (
                    <tr key={s ? s.id : `blank-${idx}`} className="h-8">
                      <td className="border border-slate-300 px-2 text-center font-mono-num">{idx + 1}</td>
                      <td className="border border-slate-300 px-2 text-center font-mono-num font-semibold">
                        {s?.roll || ''}
                      </td>
                      <td className="border border-slate-300 px-2 text-center font-mono-num text-slate-600">
                        {s?.studentCode || ''}
                      </td>
                      <td className="border border-slate-300 px-2 font-medium">{s?.name || ''}</td>
                      <td className="border border-slate-300 px-2" />
                      <td className="border border-slate-300 px-2" />
                      <td className="border border-slate-300 px-2" />
                    </tr>
                  )
                )}
              </tbody>
            </table>
            <div className="mt-10 flex items-center justify-between text-xs text-slate-600 px-4">
              <div className="border-t border-slate-400 pt-1 px-6">{tx('Invigilator Signature', 'পরিদর্শকের স্বাক্ষর')}</div>
              <div className="border-t border-slate-400 pt-1 px-6">{tx('Exam Controller / Principal', 'পরীক্ষা নিয়ন্ত্রক / প্রধান')}</div>
            </div>
          </div>
        </>
      )}

      {/* ============ 5. STUDENT WISE ATTENDANCE REPORT ============ */}
      {mode === 'att-rep-student' && (
        <>
          {renderSectionFilterBar(true)}
          {selectedStudent && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="bg-white border border-slate-200 rounded-xl p-3">
                <div className="text-[11px] text-slate-500">{tx('Marked Days', 'মোট দিন')}</div>
                <div className="text-lg font-bold text-slate-900 tabular-nums">{studentWiseCounts.total}</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-3">
                <div className="text-[11px] text-slate-500">{tx('Present', 'উপস্থিত')}</div>
                <div className="text-lg font-bold text-emerald-700 tabular-nums">{studentWiseCounts.present}</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-3">
                <div className="text-[11px] text-slate-500">{tx('Late', 'বিলম্ব')}</div>
                <div className="text-lg font-bold text-amber-600 tabular-nums">{studentWiseCounts.late}</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-3">
                <div className="text-[11px] text-slate-500">{tx('Leave', 'ছুটি')}</div>
                <div className="text-lg font-bold text-[#2563eb] tabular-nums">{studentWiseCounts.leave}</div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-3">
                <div className="text-[11px] text-slate-500">{tx('Absent', 'অনুপস্থিত')}</div>
                <div className="text-lg font-bold text-rose-600 tabular-nums">{studentWiseCounts.absent}</div>
              </div>
            </div>
          )}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {loadingSheets ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <RefreshCw className="w-4 h-4 animate-spin inline mr-2 text-[#2563eb]" />
                {tx('Loading attendance records...', 'হাজিরা তথ্য লোড হচ্ছে...')}
              </div>
            ) : !selectedStudent || studentWiseRows.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                {tx(
                  'No marked attendance sheets found for this student in the selected month.',
                  'নির্বাচিত মাসে এই শিক্ষার্থীর কোনো হাজিরা রেকর্ড পাওয়া যায়নি।'
                )}
              </div>
            ) : (
              <>
                <div className="md:hidden print:hidden divide-y divide-slate-200">
                  {studentWiseRows.map((r) => (
                    <div key={r.date} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-mono-num font-semibold text-slate-900">{r.date}</div>
                        <div className="text-[11px] text-slate-500">{resolveDayName(r.date)}</div>
                      </div>
                      <span className="capitalize font-semibold">
                        {r.status === 'present' && <span className="text-emerald-700">{tx('Present', 'উপস্থিত')}</span>}
                        {r.status === 'late' && <span className="text-amber-600">{tx('Late', 'বিলম্ব')}</span>}
                        {r.status === 'leave' && <span className="text-[#2563eb]">{tx('Leave', 'ছুটি')}</span>}
                        {r.status === 'absent' && <span className="text-rose-600">{tx('Absent', 'অনুপস্থিত')}</span>}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block print:block overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">{tx('Date', 'তারিখ')}</th>
                        <th className="px-4 py-2.5">{tx('Day', 'বার')}</th>
                        <th className="px-4 py-2.5">{tx('Student', 'শিক্ষার্থী')}</th>
                        <th className="px-4 py-2.5">{tx('Status', 'অবস্থা')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {studentWiseRows.map((r) => (
                        <tr key={r.date} className="hover:bg-slate-50/60">
                          <td className="px-4 py-2 font-mono-num text-slate-800">{r.date}</td>
                          <td className="px-4 py-2 text-slate-500">{resolveDayName(r.date)}</td>
                          <td className="px-4 py-2 font-medium text-slate-900">
                            {selectedStudent.name} (#{selectedStudent.roll})
                          </td>
                          <td className="px-4 py-2 capitalize font-semibold">
                            {r.status === 'present' && <span className="text-emerald-700">{tx('Present', 'উপস্থিত')}</span>}
                            {r.status === 'late' && <span className="text-amber-600">{tx('Late', 'বিলম্ব')}</span>}
                            {r.status === 'leave' && <span className="text-[#2563eb]">{tx('Leave', 'ছুটি')}</span>}
                            {r.status === 'absent' && <span className="text-rose-600">{tx('Absent', 'অনুপস্থিত')}</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </>
      )}

      {/* ============ 6. SECTION WISE ATTENDANCE REPORT ============ */}
      {mode === 'att-rep-section' && (
        <>
          {renderSectionFilterBar(true)}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {loadingSheets ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <RefreshCw className="w-4 h-4 animate-spin inline mr-2 text-[#2563eb]" />
                {tx('Loading section attendance...', 'শাখার হাজিরা লোড হচ্ছে...')}
              </div>
            ) : sectionStudents.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                {tx('No students in this section.', 'এই শাখায় কোনো শিক্ষার্থী নেই।')}
              </div>
            ) : (
              <>
                <div className="md:hidden print:hidden divide-y divide-slate-200">
                  {sectionWiseRows.map((r) => (
                    <div key={r.student.id} className="p-3.5 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold text-slate-900">{r.student.name}</span>
                          <span className="text-[11px] text-slate-500 font-mono-num"> · #{r.student.roll}</span>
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
                        <th className="px-3 py-2.5">{tx('Roll', 'রোল')}</th>
                        <th className="px-3 py-2.5">{tx('ID', 'আইডি')}</th>
                        <th className="px-3 py-2.5">{tx('Name', 'নাম')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Present', 'উপস্থিত')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Late', 'বিলম্ব')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Leave', 'ছুটি')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Absent', 'অনুপস্থিত')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Days', 'মোট দিন')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Rate %', 'হার %')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {sectionWiseRows.map((r) => (
                        <tr key={r.student.id} className="hover:bg-slate-50/60">
                          <td className="px-3 py-2 font-mono-num font-semibold text-slate-700">{r.student.roll}</td>
                          <td className="px-3 py-2 font-mono-num text-slate-500">{r.student.studentCode}</td>
                          <td className="px-3 py-2 font-semibold text-slate-900">{r.student.name}</td>
                          <td className="px-3 py-2 text-right text-emerald-700 font-medium">{r.present}</td>
                          <td className="px-3 py-2 text-right text-amber-600">{r.late}</td>
                          <td className="px-3 py-2 text-right text-[#2563eb]">{r.leave}</td>
                          <td className="px-3 py-2 text-right text-rose-600">{r.absent}</td>
                          <td className="px-3 py-2 text-right text-slate-700">{r.total}</td>
                          <td className="px-3 py-2 text-right font-bold text-slate-900">{r.pct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </>
      )}

      {/* ============ 7. ATTENDANCE SHEET MATRIX ============ */}
      {mode === 'att-rep-sheet' && (
        <>
          {renderSectionFilterBar(true)}
          <div className="bg-white border border-slate-200 rounded-xl p-4 overflow-x-auto">
            {loadingSheets ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <RefreshCw className="w-4 h-4 animate-spin inline mr-2 text-[#2563eb]" />
                {tx('Building monthly matrix...', 'মাসিক ম্যাট্রিক্স তৈরি হচ্ছে...')}
              </div>
            ) : loadedSheets.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                {tx('No attendance sheets marked for this month yet.', 'এই মাসে এখনো কোনো হাজিরা নেওয়া হয়নি।')}
              </div>
            ) : (
              <>
                <div className="text-center mb-3">
                  <div className="text-sm font-bold text-slate-900">{institute.name}</div>
                  <div className="text-xs text-slate-600">
                    {tx('Attendance Sheet', 'হাজিরা শিট')} · {repMonth} · {fClass} ({fSection}) · {fShift}
                  </div>
                </div>
                <table className="w-full text-[11px] border-collapse border border-slate-300">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700">
                      <th className="border border-slate-300 px-1.5 py-1">Roll</th>
                      <th className="border border-slate-300 px-2 py-1 text-left min-w-[130px]">Name</th>
                      {loadedSheets.map((sh) => (
                        <th key={sh.sheetId} className="border border-slate-300 px-1 py-1 text-center font-mono-num">
                          {sh.date.slice(8, 10)}
                        </th>
                      ))}
                      <th className="border border-slate-300 px-1.5 py-1 text-center text-emerald-700">P</th>
                      <th className="border border-slate-300 px-1.5 py-1 text-center text-rose-600">A</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sectionStudents.map((s) => {
                      let pCount = 0;
                      let aCount = 0;
                      return (
                        <tr key={s.id} className="hover:bg-slate-50">
                          <td className="border border-slate-300 px-1.5 py-1 text-center font-mono-num font-semibold">
                            {s.roll}
                          </td>
                          <td className="border border-slate-300 px-2 py-1 font-medium text-slate-900 truncate max-w-[150px]">
                            {s.name}
                          </td>
                          {loadedSheets.map((sh) => {
                            const st = sh.records[s.id];
                            if (st === 'present' || st === 'late') pCount += 1;
                            else if (st === 'absent') aCount += 1;
                            return (
                              <td key={sh.sheetId} className="border border-slate-300 px-1 py-1 text-center">
                                {st ? statusBadge(st) : '-'}
                              </td>
                            );
                          })}
                          <td className="border border-slate-300 px-1.5 py-1 text-center font-mono-num font-bold text-emerald-700">
                            {pCount}
                          </td>
                          <td className="border border-slate-300 px-1.5 py-1 text-center font-mono-num font-bold text-rose-600">
                            {aCount}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            )}
          </div>
        </>
      )}

      {/* ============ 8. LEAVE INFO REPORT ============ */}
      {mode === 'att-rep-leave' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-3 print:hidden">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                {tx('Academic Year', 'শিক্ষাবর্ষ')}
              </label>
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
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                {tx('Status', 'স্ট্যাটাস')}
              </label>
              <select
                value={leaveStatus}
                onChange={(e) =>
                  setLeaveStatus(e.target.value as 'ALL' | 'approved' | 'pending' | 'rejected')
                }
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
                placeholder={tx('Search student, ID, or class...', 'শিক্ষার্থী, আইডি বা শ্রেণি খুঁজুন...')}
                className="w-full pl-7 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] text-slate-500">{tx('Total Applications', 'মোট আবেদন')}</div>
              <div className="text-lg font-bold text-slate-900 tabular-nums">{leaveApps.length}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] text-slate-500">{tx('Approved', 'অনুমোদিত')}</div>
              <div className="text-lg font-bold text-emerald-700 tabular-nums">
                {leaveApps.filter((a) => a.status === 'approved').length}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] text-slate-500">{tx('Pending', 'অপেক্ষমাণ')}</div>
              <div className="text-lg font-bold text-amber-600 tabular-nums">
                {leaveApps.filter((a) => a.status === 'pending').length}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3">
              <div className="text-[11px] text-slate-500">{tx('Rejected', 'বাতিল')}</div>
              <div className="text-lg font-bold text-rose-600 tabular-nums">
                {leaveApps.filter((a) => a.status === 'rejected').length}
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {loadingLeave ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <RefreshCw className="w-4 h-4 animate-spin inline mr-2 text-[#2563eb]" />
                {tx('Loading leave register...', 'লোড হচ্ছে...')}
              </div>
            ) : filteredLeaveApps.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                {tx('No leave applications found for this filter.', 'কোনো ছুটির আবেদন পাওয়া যায়নি।')}
              </div>
            ) : (
              <>
                <div className="md:hidden print:hidden divide-y divide-slate-200">
                  {filteredLeaveApps.map((a) => (
                    <div key={a.id} className="p-3.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold text-slate-900">{a.studentName}</span>
                          <span className="text-[11px] text-slate-500"> · {a.className} ({a.section})</span>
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
                        <th className="px-3 py-2.5">{tx('Student ID', 'আইডি')}</th>
                        <th className="px-3 py-2.5">{tx('Name', 'নাম')}</th>
                        <th className="px-3 py-2.5">{tx('Class / Sec', 'শ্রেণি / শাখা')}</th>
                        <th className="px-3 py-2.5">{tx('Leave Type', 'ছুটির ধরন')}</th>
                        <th className="px-3 py-2.5">{tx('From – To', 'তারিখ')}</th>
                        <th className="px-3 py-2.5">{tx('Reason', 'কারণ')}</th>
                        <th className="px-3 py-2.5">{tx('Status', 'স্ট্যাটাস')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredLeaveApps.map((a) => (
                        <tr key={a.id} className="hover:bg-slate-50/60">
                          <td className="px-3 py-2 font-mono-num text-slate-500">{a.studentCode}</td>
                          <td className="px-3 py-2 font-semibold text-slate-900">{a.studentName}</td>
                          <td className="px-3 py-2 text-slate-600">{a.className} ({a.section})</td>
                          <td className="px-3 py-2 text-slate-700">{a.leaveType}</td>
                          <td className="px-3 py-2 font-mono-num text-slate-600 whitespace-nowrap">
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

      {/* ============ 9. DEVICE DATA LOG ============ */}
      {mode === 'att-device-log' && (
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
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {tx('Date', 'তারিখ')}
                  </label>
                  <input
                    type="date"
                    value={manualPunchDate}
                    onChange={(e) => setManualPunchDate(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {tx('Time', 'সময়')}
                  </label>
                  <input
                    type="time"
                    value={manualPunchTime}
                    onChange={(e) => setManualPunchTime(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {tx('Device User ID', 'ডিভাইস আইডি')}
                  </label>
                  <input
                    type="text"
                    value={manualDeviceUserId}
                    onChange={(e) => setManualDeviceUserId(e.target.value)}
                    placeholder={tx('Mapped ID / Code', 'আইডি বা কোড')}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {tx('Type', 'ধরন')}
                  </label>
                  <select
                    value={manualPunchType}
                    onChange={(e) => setManualPunchType(e.target.value as 'IN' | 'OUT')}
                    className="w-full px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    <option value="IN">IN</option>
                    <option value="OUT">OUT</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    {tx('Device', 'ডিভাইস')}
                  </label>
                  <input
                    type="text"
                    value={manualDeviceName}
                    onChange={(e) => setManualDeviceName(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                  />
                </div>
                <button
                  type="button"
                  disabled={!manualDeviceUserId.trim() || saving}
                  onClick={() => void handleAddManualPunch()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-50 rounded-lg h-[32px]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tx('Add Punch', 'যোগ করুন')}</span>
                </button>
              </div>
              <div className="text-[11px] text-slate-400">
                CSV columns: <code className="text-slate-600">date,time,deviceUserId,punchType,deviceName</code>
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
                onChange={(e) =>
                  setLogStatusFilter(e.target.value as 'ALL' | 'present' | 'late' | 'unmapped')
                }
                className="px-2.5 py-1.5 text-xs bg-white border border-blue-200 rounded-lg"
              >
                <option value="ALL">{tx('All Status', 'সবগুলো')}</option>
                <option value="present">{tx('Present', 'উপস্থিত')}</option>
                <option value="late">{tx('Late', 'বিলম্ব')}</option>
                <option value="unmapped">{tx('Unmapped', 'আনম্যাপড')}</option>
              </select>
              <span className="text-xs text-[#1e40af] tabular-nums">
                {filteredDeviceLogs.length} {tx('log(s)', 'টি লগ')}
              </span>
            </div>
            {canEdit && (
              <button
                type="button"
                disabled={syncingLogs || !logDateFilter}
                onClick={() => void handleSyncLogsToDailyAttendance()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1d4ed8] hover:bg-[#1e40af] disabled:opacity-50 rounded-lg"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingLogs ? 'animate-spin' : ''}`} />
                <span>
                  {syncingLogs
                    ? tx('Syncing...', 'সিঙ্ক হচ্ছে...')
                    : tx('Sync to Daily Attendance', 'দৈনিক হাজিরায় সিঙ্ক করুন')}
                </span>
              </button>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {loadingMeta ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <RefreshCw className="w-4 h-4 animate-spin inline mr-2 text-[#2563eb]" />
                {tx('Loading device logs...', 'লগ লোড হচ্ছে...')}
              </div>
            ) : filteredDeviceLogs.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                {tx('No punch logs found for the selected date.', 'নির্বাচিত তারিখে কোনো পাঞ্চ লগ নেই।')}
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-200">
                  {filteredDeviceLogs.map((l) => (
                    <div key={l.id} className="p-3.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          {l.studentName || <span className="text-slate-400 italic">{tx('Unmapped', 'ম্যাপ করা নেই')}</span>}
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
                        <th className="px-3 py-2.5">{tx('Matched Student', 'শিক্ষার্থী')}</th>
                        <th className="px-3 py-2.5">{tx('Punch', 'পাঞ্চ')}</th>
                        <th className="px-3 py-2.5">{tx('Device', 'ডিভাইস')}</th>
                        <th className="px-3 py-2.5">{tx('Status', 'অবস্থা')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredDeviceLogs.map((l) => (
                        <tr key={l.id} className="hover:bg-slate-50/60">
                          <td className="px-3 py-2 font-mono-num">{l.date}</td>
                          <td className="px-3 py-2 font-mono-num font-semibold">{l.time}</td>
                          <td className="px-3 py-2 font-mono-num text-slate-600">{l.deviceUserId}</td>
                          <td className="px-3 py-2">
                            {l.studentName ? (
                              <div>
                                <span className="font-semibold text-slate-900">{l.studentName}</span>{' '}
                                <span className="text-[11px] text-slate-500">
                                  ({l.className}-{l.section})
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-400 italic">{tx('Unmapped', 'ম্যাপ করা নেই')}</span>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono-num font-semibold text-slate-700">{l.punchType}</td>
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
