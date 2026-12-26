import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Download,
  FileCheck2,
  Plus,
  Printer,
  Save,
  Trash2,
  Users,
} from 'lucide-react';
import {
  getAttendanceMonthSummary,
  getAttendanceSheet,
  getLeaveRecord,
  makeMonthId,
  makeSheetId,
  saveAttendanceSheet,
  saveLeaveRecord,
} from '../services/studentService';
import { dispatchSmsCampaign } from '../services/utilitiesService';
import { useLanguage } from '../lib/i18n';
import type {
  AcademicMasterPayload,
  AttendanceSheetIndexEntry,
  AttendanceStatus,
  AttendanceSummaryDoc,
  Institute,
  LeaveApplication,
  LeaveTypeItem,
  StudentRecord,
} from '../types/portal';

interface AttendanceManagerProps {
  mode: 'att-take' | 'att-reports' | 'att-leave';
  institute: Institute;
  currentUid: string;
  canEdit?: boolean;
  masterConfig: AcademicMasterPayload;
  students: StudentRecord[];
  initialAttMode?: 'daily' | 'exam';
  initialLeaveTab?: 'applications' | 'types';
  onAttendanceSaved: (date: string) => Promise<void> | void;
  onSmsBalancesUpdated?: (masking: number, nonMasking: number) => void;
  onGoEnroll: () => void;
}

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getCurrentMonthString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export const AttendanceManager: React.FC<AttendanceManagerProps> = ({
  mode,
  institute,
  currentUid,
  canEdit = true,
  masterConfig,
  students,
  initialAttMode,
  initialLeaveTab,
  onAttendanceSaved,
  onSmsBalancesUpdated,
  onGoEnroll,
}) => {
  const { tx } = useLanguage();
  const defaultYear = masterConfig.activeYear || masterConfig.academicYears[0] || '2026';

  // Take Attendance state
  const [attMode, setAttMode] = useState<'daily' | 'exam'>(initialAttMode || 'daily');
  const [attDate, setAttDate] = useState<string>(getTodayDateString);
  const [academicYear, setAcademicYear] = useState<string>(defaultYear);
  const [department, setDepartment] = useState<string>(masterConfig.departments[0] || 'School');
  const [className, setClassName] = useState<string>(masterConfig.classes[0] || 'Six');
  const [shift, setShift] = useState<string>(masterConfig.shifts[0] || 'Day');
  const [section, setSection] = useState<string>(masterConfig.sections[0] || 'A');

  const [records, setRecords] = useState<Record<string, AttendanceStatus>>({});
  const [approvedLeaveStudentIds, setApprovedLeaveStudentIds] = useState<Set<string>>(new Set());
  const [sheetExists, setSheetExists] = useState(false);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [savingSheet, setSavingSheet] = useState(false);

  // Reports state
  const [reportMonth, setReportMonth] = useState<string>(getCurrentMonthString);
  const [reportDeptFilter, setReportDeptFilter] = useState<string>('ALL');
  const [reportModeFilter, setReportModeFilter] = useState<'ALL' | 'daily' | 'exam'>('ALL');
  const [monthSummary, setMonthSummary] = useState<AttendanceSummaryDoc | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);

  // Leave state
  const [leaveYear, setLeaveYear] = useState<string>(defaultYear);
  const [leaveSubTab, setLeaveSubTab] = useState<'applications' | 'types'>(
    initialLeaveTab || 'applications'
  );

  useEffect(() => {
    if (initialAttMode) setAttMode(initialAttMode);
  }, [initialAttMode]);

  useEffect(() => {
    if (initialLeaveTab) setLeaveSubTab(initialLeaveTab);
  }, [initialLeaveTab]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveTypeItem[]>([]);
  const [applications, setApplications] = useState<LeaveApplication[]>([]);
  const [loadingLeave, setLoadingLeave] = useState(false);
  const [savingLeave, setSavingLeave] = useState(false);

  // New leave application form
  const [leaveStudentId, setLeaveStudentId] = useState('');
  const [leaveTypeName, setLeaveTypeName] = useState('');
  const [leaveFromDate, setLeaveFromDate] = useState(getTodayDateString);
  const [leaveToDate, setLeaveToDate] = useState(getTodayDateString);
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveInitialStatus, setLeaveInitialStatus] = useState<'approved' | 'pending'>('approved');
  const [leaveStatusFilter, setLeaveStatusFilter] = useState<'ALL' | 'approved' | 'pending' | 'rejected'>('ALL');

  // New leave type form
  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeMaxDays, setNewTypeMaxDays] = useState('10');

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const activeStudents = useMemo(
    () =>
      students
        .filter((s) => s.status === 'active')
        .sort((a, b) => {
          const rA = Number(a.roll);
          const rB = Number(b.roll);
          if (!Number.isNaN(rA) && !Number.isNaN(rB) && rA !== rB) return rA - rB;
          return a.name.localeCompare(b.name);
        }),
    [students]
  );

  const matchingStudents = useMemo(() => {
    return activeStudents.filter(
      (s) =>
        s.academicYear === academicYear &&
        s.department === department &&
        s.className === className &&
        s.shift === shift &&
        s.section === section
    );
  }, [activeStudents, academicYear, department, className, shift, section]);

  // Load Attendance Sheet & Approved Leaves for selected combination
  useEffect(() => {
    if (mode !== 'att-take') return;
    let cancelled = false;

    async function loadSheetAndLeaves() {
      setLoadingSheet(true);
      setFeedback(null);
      try {
        const sheetId = makeSheetId(
          attDate,
          attMode,
          academicYear,
          department,
          className,
          shift,
          section
        );
        const [sheetDoc, leaveDoc] = await Promise.all([
          getAttendanceSheet(institute.id, sheetId),
          getLeaveRecord(institute.id, academicYear),
        ]);
        if (cancelled) return;

        const onLeaveSet = new Set<string>();
        for (const app of leaveDoc.applications) {
          if (app.status === 'approved' && app.fromDate <= attDate && attDate <= app.toDate) {
            onLeaveSet.add(app.studentId);
          }
        }
        setApprovedLeaveStudentIds(onLeaveSet);

        const nextRecords: Record<string, AttendanceStatus> = {};
        if (sheetDoc) {
          setSheetExists(true);
          for (const st of matchingStudents) {
            nextRecords[st.id] =
              sheetDoc.records[st.id] || (onLeaveSet.has(st.id) ? 'leave' : 'present');
          }
        } else {
          setSheetExists(false);
          for (const st of matchingStudents) {
            nextRecords[st.id] = onLeaveSet.has(st.id) ? 'leave' : 'present';
          }
        }
        setRecords(nextRecords);
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Unable to load attendance sheet.',
          });
        }
      } finally {
        if (!cancelled) setLoadingSheet(false);
      }
    }

    void loadSheetAndLeaves();
    return () => {
      cancelled = true;
    };
  }, [
    mode,
    institute.id,
    attDate,
    attMode,
    academicYear,
    department,
    className,
    shift,
    section,
    matchingStudents,
  ]);

  // Load Monthly Summary Report
  useEffect(() => {
    if (mode !== 'att-reports') return;
    let cancelled = false;
    async function loadReport() {
      setLoadingReport(true);
      setFeedback(null);
      try {
        const mId = makeMonthId(`${reportMonth}-01`);
        const docData = await getAttendanceMonthSummary(institute.id, mId);
        if (!cancelled) setMonthSummary(docData);
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Unable to load monthly attendance summary.',
          });
        }
      } finally {
        if (!cancelled) setLoadingReport(false);
      }
    }
    void loadReport();
    return () => {
      cancelled = true;
    };
  }, [mode, institute.id, reportMonth]);

  // Load Leave Record
  useEffect(() => {
    if (mode !== 'att-leave') return;
    let cancelled = false;
    async function loadLeaves() {
      setLoadingLeave(true);
      setFeedback(null);
      try {
        const docData = await getLeaveRecord(institute.id, leaveYear);
        if (!cancelled) {
          setLeaveTypes(docData.leaveTypes);
          setApplications(docData.applications);
          if (docData.leaveTypes.length > 0 && !leaveTypeName) {
            setLeaveTypeName(docData.leaveTypes[0].name);
          }
        }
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
    void loadLeaves();
    return () => {
      cancelled = true;
    };
  }, [mode, institute.id, leaveYear, leaveTypeName]);

  const sheetCounts = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    let leave = 0;
    for (const st of matchingStudents) {
      const status = records[st.id] || 'present';
      if (status === 'present') present += 1;
      else if (status === 'absent') absent += 1;
      else if (status === 'late') late += 1;
      else leave += 1;
    }
    const total = matchingStudents.length;
    const pct = total > 0 ? Math.round(((present + late) / total) * 100) : 0;
    return { present, absent, late, leave, total, pct };
  }, [matchingStudents, records]);

  const setStudentStatus = (studentId: string, status: AttendanceStatus) => {
    if (!canEdit) return;
    setRecords((prev) => ({ ...prev, [studentId]: status }));
  };

  const markAll = (status: AttendanceStatus) => {
    if (!canEdit) return;
    const next: Record<string, AttendanceStatus> = {};
    for (const st of matchingStudents) {
      next[st.id] = approvedLeaveStudentIds.has(st.id) && status === 'present' ? 'leave' : status;
    }
    setRecords(next);
  };

  const handleSaveSheet = async () => {
    if (!canEdit || matchingStudents.length === 0) return;
    setSavingSheet(true);
    setFeedback(null);
    try {
      const cleanRecords: Record<string, AttendanceStatus> = {};
      for (const st of matchingStudents) {
        cleanRecords[st.id] = records[st.id] || 'present';
      }
      await saveAttendanceSheet(institute.id, currentUid, {
        date: attDate,
        attendanceMode: attMode,
        academicYear,
        department,
        className,
        shift,
        section,
        records: cleanRecords,
      });
      setSheetExists(true);
      await onAttendanceSaved(attDate);

      let smsNoteEn = '';
      let smsNoteBn = '';
      if (attMode === 'daily' && masterConfig.generalConfig?.realTimePresentSms === 'yes') {
        const presentPhones = matchingStudents
          .filter((st) => cleanRecords[st.id] === 'present' || cleanRecords[st.id] === 'late')
          .map((st) => st.guardianPhone.trim())
          .filter((p) => p.length >= 6);

        if (presentPhones.length > 0) {
          const channel =
            masterConfig.generalConfig?.defaultSmsType === 'Masking' ? 'masking' : 'non-masking';
          try {
            const smsRes = await dispatchSmsCampaign({
              institute,
              uid: currentUid,
              yearId: academicYear,
              channel,
              audienceLabel: `Attendance (${className}-${section}, ${attDate})`,
              phones: presentPhones,
              message: `Dear Guardian, your ward is marked PRESENT at ${institute.name} on ${attDate} (${className}-${section}).`,
            });
            onSmsBalancesUpdated?.(smsRes.nextMasking, smsRes.nextNonMasking);
            smsNoteEn = ` Real-Time Present SMS queued (${presentPhones.length}).`;
            smsNoteBn = ` রিয়েল-টাইম উপস্থিতি এসএমএস কিউ হয়েছে (${presentPhones.length}টি)।`;
          } catch {
            smsNoteEn = ' (Auto Present SMS skipped: check SMS balance.)';
            smsNoteBn = ' (অটো এসএমএস পাঠানো যায়নি: এসএমএস ব্যালেন্স যাচাই করুন।)';
          }
        }
      }

      setFeedback({
        type: 'success',
        text: tx(
          `Attendance saved for ${className} (${section}) on ${attDate}.${smsNoteEn}`,
          `${attDate} তারিখের ${className} (${section})-এর হাজিরা সংরক্ষণ করা হয়েছে।${smsNoteBn}`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Failed to save attendance sheet.', 'হাজিরা শিট সংরক্ষণ করা যায়নি।'),
      });
    } finally {
      setSavingSheet(false);
    }
  };

  const reportEntries = useMemo(() => {
    const list = Object.values(monthSummary?.sheetIndex || {}) as AttendanceSheetIndexEntry[];
    return list
      .filter((entry) => {
        if (reportDeptFilter !== 'ALL' && entry.department !== reportDeptFilter) return false;
        if (reportModeFilter !== 'ALL' && entry.mode !== reportModeFilter) return false;
        return true;
      })
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.className.localeCompare(b.className)));
  }, [monthSummary, reportDeptFilter, reportModeFilter]);

  const reportTotals = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    let leave = 0;
    let total = 0;
    for (const item of reportEntries) {
      present += item.present;
      absent += item.absent;
      late += item.late;
      leave += item.leave;
      total += item.total;
    }
    const pct = total > 0 ? Math.round(((present + late) / total) * 100) : 0;
    return { sheets: reportEntries.length, present, absent, late, leave, total, pct };
  }, [reportEntries]);

  const handleExportReportCsv = () => {
    const headers = ['Date', 'Mode', 'Department', 'Class', 'Shift', 'Section', 'Present', 'Absent', 'Late', 'Leave', 'Total', 'Present%'];
    const rowsCsv = reportEntries.map((e) => {
      const pct = e.total > 0 ? Math.round(((e.present + e.late) / e.total) * 100) : 0;
      return [
        e.date,
        e.mode,
        e.department,
        e.className,
        e.shift,
        e.section,
        String(e.present),
        String(e.absent),
        String(e.late),
        String(e.leave),
        String(e.total),
        `${pct}%`,
      ]
        .map((val) => `"${val.replace(/"/g, '""')}"`)
        .join(',');
    });
    const csv = [headers.join(','), ...rowsCsv].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${institute.code}_attendance_${reportMonth}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleSubmitLeaveApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const stu = activeStudents.find((s) => s.id === leaveStudentId);
    if (!stu) {
      setFeedback({
        type: 'error',
        text: tx('Please select a student first.', 'অনুগ্রহ করে প্রথমে একজন শিক্ষার্থী নির্বাচন করুন।'),
      });
      return;
    }
    if (!leaveFromDate || !leaveToDate || leaveToDate < leaveFromDate) {
      setFeedback({
        type: 'error',
        text: tx(
          'To Date must be on or after From Date.',
          'শেষ তারিখ অবশ্যই শুরুর তারিখ বা তার পরের হতে হবে।'
        ),
      });
      return;
    }
    setSavingLeave(true);
    setFeedback(null);
    try {
      const newApp: LeaveApplication = {
        id: `lv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        studentId: stu.id,
        studentName: stu.name,
        studentCode: stu.studentCode,
        department: stu.department,
        className: stu.className,
        section: stu.section,
        leaveType: leaveTypeName || leaveTypes[0]?.name || 'Sick Leave',
        fromDate: leaveFromDate,
        toDate: leaveToDate,
        reason: leaveReason.trim() || 'Leave request',
        status: leaveInitialStatus,
      };
      const nextApps = [newApp, ...applications];
      await saveLeaveRecord(institute.id, leaveYear, currentUid, leaveTypes, nextApps);
      setApplications(nextApps);
      setLeaveReason('');
      setFeedback({
        type: 'success',
        text: tx(
          `Leave application saved for ${stu.name}.`,
          `${stu.name}-এর ছুটির আবেদন সংরক্ষণ করা হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Unable to save leave application.', 'ছুটির আবেদন সংরক্ষণ করা যায়নি।'),
      });
    } finally {
      setSavingLeave(false);
    }
  };

  const handleUpdateLeaveStatus = async (
    appId: string,
    status: 'approved' | 'pending' | 'rejected'
  ) => {
    if (!canEdit) return;
    setSavingLeave(true);
    setFeedback(null);
    try {
      const nextApps = applications.map((a) => (a.id === appId ? { ...a, status } : a));
      await saveLeaveRecord(institute.id, leaveYear, currentUid, leaveTypes, nextApps);
      setApplications(nextApps);
      const statusLabel =
        status === 'approved'
          ? tx('approved', 'অনুমোদিত')
          : status === 'rejected'
            ? tx('rejected', 'বাতিল')
            : tx('pending', 'অপেক্ষমাণ');
      setFeedback({
        type: 'success',
        text: tx(`Leave application marked as ${status}.`, `ছুটির আবেদনটি "${statusLabel}" হিসেবে চিহ্নিত হয়েছে।`),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Unable to update leave status.', 'ছুটির অবস্থা আপডেট করা যায়নি।'),
      });
    } finally {
      setSavingLeave(false);
    }
  };

  const handleDeleteLeaveApp = async (appId: string) => {
    if (!canEdit) return;
    setSavingLeave(true);
    setFeedback(null);
    try {
      const nextApps = applications.filter((a) => a.id !== appId);
      await saveLeaveRecord(institute.id, leaveYear, currentUid, leaveTypes, nextApps);
      setApplications(nextApps);
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Unable to delete application.', 'আবেদনটি মুছে ফেলা যায়নি।'),
      });
    } finally {
      setSavingLeave(false);
    }
  };

  const handleAddLeaveType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const trimmed = newTypeName.trim();
    const maxDays = Math.max(1, Number(newTypeMaxDays) || 10);
    if (!trimmed) return;
    setSavingLeave(true);
    setFeedback(null);
    try {
      const nextTypes: LeaveTypeItem[] = [
        ...leaveTypes,
        { id: `lt_${Date.now()}`, name: trimmed, maxDays },
      ];
      await saveLeaveRecord(institute.id, leaveYear, currentUid, nextTypes, applications);
      setLeaveTypes(nextTypes);
      setNewTypeName('');
      setFeedback({
        type: 'success',
        text: tx(`Leave type "${trimmed}" added.`, `"${trimmed}" ছুটির ধরন যোগ করা হয়েছে।`),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Unable to add leave type.', 'ছুটির ধরন যোগ করা যায়নি।'),
      });
    } finally {
      setSavingLeave(false);
    }
  };

  const handleDeleteLeaveType = async (id: string) => {
    if (!canEdit) return;
    if (leaveTypes.length <= 1) {
      setFeedback({
        type: 'error',
        text: tx(
          'At least one leave type must remain configured.',
          'অন্তত একটি ছুটির ধরন কনফিগার করা থাকতে হবে।'
        ),
      });
      return;
    }
    setSavingLeave(true);
    setFeedback(null);
    try {
      const nextTypes = leaveTypes.filter((t) => t.id !== id);
      await saveLeaveRecord(institute.id, leaveYear, currentUid, nextTypes, applications);
      setLeaveTypes(nextTypes);
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Unable to remove leave type.', 'ছুটির ধরন মুছে ফেলা যায়নি।'),
      });
    } finally {
      setSavingLeave(false);
    }
  };

  const filteredApplications = useMemo(() => {
    if (leaveStatusFilter === 'ALL') return applications;
    return applications.filter((a) => a.status === leaveStatusFilter);
  }, [applications, leaveStatusFilter]);

  if (mode === 'att-take') {
    return (
      <div className="space-y-5">
        {!canEdit && (
          <div className="px-4 py-3 rounded-xl border bg-amber-50 border-amber-200 text-amber-800 text-xs">
            {tx(
              'You have view-only access. Attendance marking and sheet saving are disabled.',
              'আপনার শুধুমাত্র দেখার অনুমতি রয়েছে। হাজিরা নেওয়া ও সংরক্ষণ করা বন্ধ রয়েছে।'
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

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-base font-bold text-slate-900">
                {tx('Student Attendance Sheet', 'শিক্ষার্থী হাজিরা শিট')}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {tx(
                  'Mark daily or exam attendance by class & section. Approved leaves are pre-marked automatically.',
                  'শ্রেণি ও শাখা অনুযায়ী দৈনিক বা পরীক্ষার হাজিরা দিন। অনুমোদিত ছুটি স্বয়ংক্রিয়ভাবে যুক্ত হবে।'
                )}
              </p>
            </div>
            <div className="inline-flex flex-wrap rounded-lg border border-slate-200 p-0.5 bg-slate-50 self-start max-w-full">
              <button
                type="button"
                onClick={() => setAttMode('daily')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  attMode === 'daily'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tx('Daily Attendance', 'দৈনিক হাজিরা')}
              </button>
              <button
                type="button"
                onClick={() => setAttMode('exam')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  attMode === 'exam'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tx('Exam Attendance', 'পরীক্ষার হাজিরা')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {tx('Date', 'তারিখ')}
              </label>
              <input
                type="date"
                value={attDate}
                onChange={(e) => setAttDate(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {tx('Academic Year', 'শিক্ষাবর্ষ')}
              </label>
              <select
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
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
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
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
                {tx('Class / Program', 'শ্রেণি / প্রোগ্রাম')}
              </label>
              <select
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {masterConfig.classes.map((c) => (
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
                value={shift}
                onChange={(e) => setShift(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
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
                value={section}
                onChange={(e) => setSection(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {masterConfig.sections.map((sec) => (
                  <option key={sec} value={sec}>
                    {sec}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <span className="text-slate-500">
                {tx('Total', 'মোট')}:{' '}
                <strong className="text-slate-900 tabular-nums">
                  {sheetCounts.total.toLocaleString('en-US')}
                </strong>
              </span>
              <span className="text-emerald-700">
                {tx('Present', 'উপস্থিত')}:{' '}
                <strong className="tabular-nums">{sheetCounts.present.toLocaleString('en-US')}</strong>
              </span>
              <span className="text-rose-700">
                {tx('Absent', 'অনুপস্থিত')}:{' '}
                <strong className="tabular-nums">{sheetCounts.absent.toLocaleString('en-US')}</strong>
              </span>
              <span className="text-amber-700">
                {tx('Late', 'বিলম্ব')}:{' '}
                <strong className="tabular-nums">{sheetCounts.late.toLocaleString('en-US')}</strong>
              </span>
              <span className="text-indigo-700">
                {tx('Leave', 'ছুটি')}:{' '}
                <strong className="tabular-nums">{sheetCounts.leave.toLocaleString('en-US')}</strong>
              </span>
              <span className="text-slate-700">
                {tx('Rate', 'হার')}:{' '}
                <strong className="font-mono-num">{sheetCounts.pct.toLocaleString('en-US')}%</strong>
              </span>
              <span className="text-[11px] text-slate-500">
                {sheetExists
                  ? tx('Saved sheet loaded', 'সংরক্ষিত শিট লোড হয়েছে')
                  : tx('New draft sheet', 'নতুন খসড়া শিট')}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canEdit && (
                <>
                  <button
                    type="button"
                    onClick={() => markAll('present')}
                    disabled={matchingStudents.length === 0}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-50"
                  >
                    {tx('Mark All Present', 'সবাইকে উপস্থিত দিন')}
                  </button>
                  <button
                    type="button"
                    onClick={() => markAll('absent')}
                    disabled={matchingStudents.length === 0}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-50"
                  >
                    {tx('Mark All Absent', 'সবাইকে অনুপস্থিত দিন')}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                disabled={matchingStudents.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-50"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{tx('Print Sheet', 'প্রিন্ট শিট')}</span>
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={handleSaveSheet}
                  disabled={savingSheet || loadingSheet || matchingStudents.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {savingSheet
                      ? tx('Saving...', 'সংরক্ষণ হচ্ছে...')
                      : tx('Save Attendance', 'হাজিরা সংরক্ষণ করুন')}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {loadingSheet ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {tx('Loading attendance sheet...', 'হাজিরা শিট লোড হচ্ছে...')}
            </div>
          ) : matchingStudents.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <Users className="w-7 h-7 text-slate-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-800">
                {tx(
                  `No active students found for ${department} · ${className} · ${shift} · Section ${section} (${academicYear})`,
                  `${department} · ${className} · ${shift} · শাখা ${section} (${academicYear})-এ কোনো সক্রিয় শিক্ষার্থী পাওয়া যায়নি`
                )}
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {tx(
                  'Enroll students in this academic combination or switch the filters above to take attendance.',
                  'এই শ্রেণিতে শিক্ষার্থী ভর্তি করুন অথবা হাজিরা নিতে উপরের ফিল্টার পরিবর্তন করুন।'
                )}
              </p>
              {canEdit && (
                <button
                  type="button"
                  onClick={onGoEnroll}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tx('Enroll Students', 'শিক্ষার্থী ভর্তি করুন')}</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Mobile attendance cards */}
              <div className="md:hidden divide-y divide-slate-200">
                {matchingStudents.map((stu) => {
                  const currentStatus = records[stu.id] || 'present';
                  const hasApprovedLeave = approvedLeaveStudentIds.has(stu.id);
                  return (
                    <div key={stu.id} className="p-3.5 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate">
                            <span className="font-mono-num text-[#2563eb] mr-1.5">#{stu.roll}</span>
                            {stu.name}
                          </div>
                          <div className="text-[11px] font-mono-num text-slate-500">
                            {stu.studentCode} · {stu.guardianPhone || '—'}
                          </div>
                          {hasApprovedLeave && (
                            <div className="text-[11px] text-indigo-700 font-medium mt-0.5">
                              {tx(`Approved Leave on ${attDate}`, `${attDate} তারিখে অনুমোদিত ছুটি`)}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {(
                          [
                            {
                              key: 'present',
                              label: tx('Present', 'উপস্থিত'),
                              activeCls: 'bg-emerald-600 text-white border-emerald-600',
                            },
                            {
                              key: 'absent',
                              label: tx('Absent', 'অনুপস্থিত'),
                              activeCls: 'bg-rose-600 text-white border-rose-600',
                            },
                            {
                              key: 'late',
                              label: tx('Late', 'বিলম্ব'),
                              activeCls: 'bg-amber-500 text-white border-amber-500',
                            },
                            {
                              key: 'leave',
                              label: tx('Leave', 'ছুটি'),
                              activeCls: 'bg-indigo-600 text-white border-indigo-600',
                            },
                          ] as const
                        ).map((btn) => {
                          const active = currentStatus === btn.key;
                          return (
                            <button
                              key={btn.key}
                              type="button"
                              disabled={!canEdit}
                              onClick={() => setStudentStatus(stu.id, btn.key)}
                              className={`min-h-[38px] px-1.5 py-1.5 text-[11px] font-semibold rounded-lg border transition-colors disabled:opacity-75 disabled:cursor-default ${
                                active
                                  ? btn.activeCls
                                  : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                              }`}
                            >
                              {btn.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-2.5 px-4 w-20">{tx('Roll', 'রোল')}</th>
                      <th className="py-2.5 px-4 w-36">{tx('Student ID', 'শিক্ষার্থী আইডি')}</th>
                      <th className="py-2.5 px-4">{tx('Student Name', 'শিক্ষার্থীর নাম')}</th>
                      <th className="py-2.5 px-4">{tx('Guardian Phone', 'অভিভাবকের ফোন')}</th>
                      <th className="py-2.5 px-4 text-right">{tx('Attendance Status', 'হাজিরার অবস্থা')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {matchingStudents.map((stu) => {
                      const currentStatus = records[stu.id] || 'present';
                      const hasApprovedLeave = approvedLeaveStudentIds.has(stu.id);
                      return (
                        <tr key={stu.id} className="hover:bg-slate-50/60">
                          <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-800">
                            {stu.roll}
                          </td>
                          <td className="py-2.5 px-4 font-mono-num text-slate-600">{stu.studentCode}</td>
                          <td className="py-2.5 px-4">
                            <div className="font-semibold text-slate-900">{stu.name}</div>
                            {hasApprovedLeave && (
                              <div className="text-[11px] text-indigo-700 font-medium">
                                {tx(`Approved Leave on ${attDate}`, `${attDate} তারিখে অনুমোদিত ছুটি`)}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-4 font-mono-num text-slate-600">
                            {stu.guardianPhone || '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              {(
                                [
                                  {
                                    key: 'present',
                                    label: tx('Present', 'উপস্থিত'),
                                    activeCls: 'bg-emerald-600 text-white border-emerald-600',
                                  },
                                  {
                                    key: 'absent',
                                    label: tx('Absent', 'অনুপস্থিত'),
                                    activeCls: 'bg-rose-600 text-white border-rose-600',
                                  },
                                  {
                                    key: 'late',
                                    label: tx('Late', 'বিলম্ব'),
                                    activeCls: 'bg-amber-500 text-white border-amber-500',
                                  },
                                  {
                                    key: 'leave',
                                    label: tx('Leave', 'ছুটি'),
                                    activeCls: 'bg-indigo-600 text-white border-indigo-600',
                                  },
                                ] as const
                              ).map((btn) => {
                                const active = currentStatus === btn.key;
                                return (
                                  <button
                                    key={btn.key}
                                    type="button"
                                    disabled={!canEdit}
                                    onClick={() => setStudentStatus(stu.id, btn.key)}
                                    className={`px-2.5 py-1 text-[11px] font-semibold rounded border transition-colors disabled:opacity-75 disabled:cursor-default ${
                                      active
                                        ? btn.activeCls
                                        : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                                    }`}
                                  >
                                    {btn.label}
                                  </button>
                                );
                              })}
                            </div>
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
      </div>
    );
  }

  if (mode === 'att-reports') {
    return (
      <div className="space-y-5">
        {feedback && (
          <div className="ip-anim-toast px-4 py-3 rounded-xl border bg-rose-50 border-rose-200 text-rose-800 text-xs">
            {feedback.text}
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-base font-bold text-slate-900">
                {tx('Monthly Attendance Reports', 'মাসিক হাজিরা প্রতিবেদন')}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {tx(
                  'Review daily and exam attendance logs across departments and classes.',
                  'বিভাগ ও শ্রেণি অনুযায়ী দৈনিক এবং পরীক্ষার হাজিরার হিসাব দেখুন।'
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportReportCsv}
                disabled={reportEntries.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{tx('Export CSV', 'CSV ডাউনলোড')}</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{tx('Print Report', 'রিপোর্ট প্রিন্ট')}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {tx('Month', 'মাস')}
              </label>
              <input
                type="month"
                value={reportMonth}
                onChange={(e) => setReportMonth(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {tx('Department', 'বিভাগ')}
              </label>
              <select
                value={reportDeptFilter}
                onChange={(e) => setReportDeptFilter(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="ALL">{tx('All Departments', 'সকল বিভাগ')}</option>
                {masterConfig.departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {tx('Attendance Mode', 'হাজিরার ধরন')}
              </label>
              <select
                value={reportModeFilter}
                onChange={(e) => setReportModeFilter(e.target.value as 'ALL' | 'daily' | 'exam')}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="ALL">{tx('All Modes', 'সকল ধরন')}</option>
                <option value="daily">{tx('Daily', 'দৈনিক')}</option>
                <option value="exam">{tx('Exam', 'পরীক্ষা')}</option>
              </select>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">{tx('Sheets Recorded', 'সংরক্ষিত শিট')}</div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
              {reportTotals.sheets.toLocaleString('en-US')}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {reportTotals.total.toLocaleString('en-US')}{' '}
              {tx('student markings', 'জন শিক্ষার্থীর হাজিরা')}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">{tx('Attendance Rate', 'উপস্থিতির হার')}</div>
            <div className="text-2xl font-bold text-[#2563eb] mt-1 tabular-nums">
              {reportTotals.pct.toLocaleString('en-US')}%
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {tx('Present', 'উপস্থিত')} {reportTotals.present.toLocaleString('en-US')} ·{' '}
              {tx('Late', 'বিলম্ব')} {reportTotals.late.toLocaleString('en-US')}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">{tx('Absences Logged', 'অনুপস্থিতি')}</div>
            <div className="text-2xl font-bold text-rose-700 mt-1 tabular-nums">
              {reportTotals.absent.toLocaleString('en-US')}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {tx('Unexcused absences', 'ছুটিহীন অনুপস্থিতি')}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">{tx('Approved Leaves', 'অনুমোদিত ছুটি')}</div>
            <div className="text-2xl font-bold text-indigo-700 mt-1 tabular-nums">
              {reportTotals.leave.toLocaleString('en-US')}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {tx('Marked on leave', 'ছুটিতে চিহ্নিত')}
            </div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {loadingReport ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {tx('Loading monthly report...', 'মাসিক প্রতিবেদন লোড হচ্ছে...')}
            </div>
          ) : reportEntries.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {tx('No attendance sheets recorded for', 'নির্বাচিত ফিল্টারসহ')}{' '}
              <strong className="font-mono-num">{reportMonth}</strong>{' '}
              {tx('with the selected filters.', 'মাসের কোনো হাজিরা শিট পাওয়া যায়নি।')}
            </div>
          ) : (
            <>
              <div className="md:hidden divide-y divide-slate-200">
                {reportEntries.map((row) => {
                  const rate = row.total > 0 ? Math.round(((row.present + row.late) / row.total) * 100) : 0;
                  return (
                    <div key={row.sheetId} className="p-3.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900">
                            {row.className} · {row.shift} · {row.section}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono-num">
                            {row.date} · {row.department} · {row.mode === 'exam' ? tx('Exam', 'পরীক্ষা') : tx('Daily', 'দৈনিক')}
                          </div>
                        </div>
                        <span className="font-mono-num font-bold text-slate-900 text-sm">
                          {rate.toLocaleString('en-US')}%
                        </span>
                      </div>
                      <div className="grid grid-cols-5 gap-1 text-[11px] bg-slate-50 rounded-lg p-2 text-center font-mono-num">
                        <div>
                          <div className="text-[10px] text-slate-500">{tx('Pres.', 'উপ.')}</div>
                          <div className="font-bold text-emerald-700">{row.present}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">{tx('Abs.', 'অনু.')}</div>
                          <div className="font-bold text-rose-700">{row.absent}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">{tx('Late', 'বিলম্ব')}</div>
                          <div className="font-bold text-amber-700">{row.late}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">{tx('Leave', 'ছুটি')}</div>
                          <div className="font-bold text-indigo-700">{row.leave}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">{tx('Total', 'মোট')}</div>
                          <div className="font-bold text-slate-900">{row.total}</div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-2.5 px-4">{tx('Date', 'তারিখ')}</th>
                      <th className="py-2.5 px-4">{tx('Mode', 'ধরন')}</th>
                      <th className="py-2.5 px-4">{tx('Department', 'বিভাগ')}</th>
                      <th className="py-2.5 px-4">
                        {tx('Class · Shift · Section', 'শ্রেণি · শিফট · শাখা')}
                      </th>
                      <th className="py-2.5 px-4 text-right">{tx('Present', 'উপস্থিত')}</th>
                      <th className="py-2.5 px-4 text-right">{tx('Absent', 'অনুপস্থিত')}</th>
                      <th className="py-2.5 px-4 text-right">{tx('Late', 'বিলম্ব')}</th>
                      <th className="py-2.5 px-4 text-right">{tx('Leave', 'ছুটি')}</th>
                      <th className="py-2.5 px-4 text-right">{tx('Total', 'মোট')}</th>
                      <th className="py-2.5 px-4 text-right">{tx('Rate', 'হার')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {reportEntries.map((row) => {
                      const rate = row.total > 0 ? Math.round(((row.present + row.late) / row.total) * 100) : 0;
                      return (
                        <tr key={row.sheetId} className="hover:bg-slate-50/60">
                          <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-900">{row.date}</td>
                          <td className="py-2.5 px-4 capitalize text-slate-700">
                            {row.mode === 'exam' ? tx('Exam', 'পরীক্ষা') : tx('Daily', 'দৈনিক')}
                          </td>
                          <td className="py-2.5 px-4 text-slate-700">{row.department}</td>
                          <td className="py-2.5 px-4 text-slate-800 font-medium">
                            {row.className} · {row.shift} · {row.section}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num text-emerald-700 font-semibold">
                            {row.present.toLocaleString('en-US')}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num text-rose-700">
                            {row.absent.toLocaleString('en-US')}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num text-amber-700">
                            {row.late.toLocaleString('en-US')}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num text-indigo-700">
                            {row.leave.toLocaleString('en-US')}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num text-slate-900 font-semibold">
                            {row.total.toLocaleString('en-US')}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-num font-bold text-slate-900">
                            {rate.toLocaleString('en-US')}%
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
      </div>
    );
  }

  // att-leave mode
  return (
    <div className="space-y-5">
      {!canEdit && (
        <div className="px-4 py-3 rounded-xl border bg-amber-50 border-amber-200 text-amber-800 text-xs">
          {tx(
            'You have view-only access. Leave submissions, approvals, and category edits are disabled.',
            'আপনার শুধুমাত্র দেখার অনুমতি রয়েছে। ছুটির আবেদন, অনুমোদন ও ধরন পরিবর্তন বন্ধ রয়েছে।'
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

      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-slate-900">
            {tx('Student Leave Management', 'শিক্ষার্থী ছুটি ব্যবস্থাপনা')}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {tx(
              'Configure leave types and manage student leave requests. Approved leaves automatically pre-fill attendance sheets.',
              'ছুটির ধরন নির্ধারণ করুন এবং শিক্ষার্থীদের ছুটির আবেদন পরিচালনা করুন। অনুমোদিত ছুটি স্বয়ংক্রিয়ভাবে হাজিরা শিটে যুক্ত হয়।'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={leaveYear}
            onChange={(e) => setLeaveYear(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
          >
            {masterConfig.academicYears.map((y) => (
              <option key={y} value={y}>
                {tx(`Year ${y}`, `সাল ${y}`)}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
            <button
              type="button"
              onClick={() => setLeaveSubTab('applications')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                leaveSubTab === 'applications'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tx('Applications', 'আবেদনসমূহ')} ({applications.length.toLocaleString('en-US')})
            </button>
            <button
              type="button"
              onClick={() => setLeaveSubTab('types')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                leaveSubTab === 'types'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tx('Leave Types', 'ছুটির ধরন')} ({leaveTypes.length.toLocaleString('en-US')})
            </button>
          </div>
        </div>
      </div>

      {loadingLeave ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          {tx('Loading leave records...', 'ছুটির তথ্য লোড হচ্ছে...')}
        </div>
      ) : leaveSubTab === 'applications' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {canEdit && (
            <form
              onSubmit={handleSubmitLeaveApp}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5 h-fit"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <FileCheck2 className="w-4 h-4 text-[#2563eb]" />
                <span>{tx('New Leave Application', 'নতুন ছুটির আবেদন')}</span>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {tx('Student', 'শিক্ষার্থী')}
                </label>
                <select
                  value={leaveStudentId}
                  onChange={(e) => setLeaveStudentId(e.target.value)}
                  required
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">{tx('Select active student...', 'সক্রিয় শিক্ষার্থী নির্বাচন করুন...')}</option>
                  {activeStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.className} - {s.section}, {tx('Roll', 'রোল')} {s.roll})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('Leave Type', 'ছুটির ধরন')}
                  </label>
                  <select
                    value={leaveTypeName}
                    onChange={(e) => setLeaveTypeName(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {leaveTypes.map((lt) => (
                      <option key={lt.id} value={lt.name}>
                        {lt.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('Initial Status', 'প্রাথমিক অবস্থা')}
                  </label>
                  <select
                    value={leaveInitialStatus}
                    onChange={(e) => setLeaveInitialStatus(e.target.value as 'approved' | 'pending')}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="approved">{tx('Approved', 'অনুমোদিত')}</option>
                    <option value="pending">{tx('Pending Review', 'অপেক্ষমাণ')}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('From Date', 'শুরুর তারিখ')}
                  </label>
                  <input
                    type="date"
                    value={leaveFromDate}
                    onChange={(e) => setLeaveFromDate(e.target.value)}
                    required
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('To Date', 'শেষ তারিখ')}
                  </label>
                  <input
                    type="date"
                    value={leaveToDate}
                    onChange={(e) => setLeaveToDate(e.target.value)}
                    required
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {tx('Reason / Note', 'কারণ / নোট')}
                </label>
                <textarea
                  rows={2}
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  placeholder={tx(
                    'Guardian request, medical note, or family event...',
                    'অভিভাবকের অনুরোধ, অসুস্থতা বা পারিবারিক কারণ...'
                  )}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <button
                type="submit"
                disabled={savingLeave || activeStudents.length === 0}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>
                  {savingLeave
                    ? tx('Saving...', 'সংরক্ষণ হচ্ছে...')
                    : tx('Submit Leave Application', 'ছুটির আবেদন জমা দিন')}
                </span>
              </button>
            </form>
          )}

          <div
            className={`${
              canEdit ? 'lg:col-span-2' : 'lg:col-span-3'
            } bg-white border border-slate-200 rounded-xl overflow-hidden`}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <CalendarCheck className="w-4 h-4 text-[#2563eb]" />
                <span>
                  {tx('Leave Applications', 'ছুটির আবেদন তালিকা')} (
                  {filteredApplications.length.toLocaleString('en-US')})
                </span>
              </div>
              <select
                value={leaveStatusFilter}
                onChange={(e) =>
                  setLeaveStatusFilter(e.target.value as 'ALL' | 'approved' | 'pending' | 'rejected')
                }
                className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="ALL">{tx('All Status', 'সকল অবস্থা')}</option>
                <option value="approved">{tx('Approved', 'অনুমোদিত')}</option>
                <option value="pending">{tx('Pending', 'অপেক্ষমাণ')}</option>
                <option value="rejected">{tx('Rejected', 'প্রত্যাখ্যাত')}</option>
              </select>
            </div>

            {filteredApplications.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {tx(
                  `No leave applications recorded for Year ${leaveYear}.`,
                  `${leaveYear} সালের জন্য কোনো ছুটির আবেদন পাওয়া যায়নি।`
                )}
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-200">
                  {filteredApplications.map((app) => (
                    <div key={app.id} className="p-3.5 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{app.studentName}</div>
                          <div className="text-[11px] text-slate-500 font-mono-num">
                            {app.studentCode} · {app.className} ({app.section})
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-semibold shrink-0 ${
                            app.status === 'approved'
                              ? 'text-emerald-700'
                              : app.status === 'rejected'
                                ? 'text-rose-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {app.status === 'approved'
                            ? tx('Approved', 'অনুমোদিত')
                            : app.status === 'rejected'
                              ? tx('Rejected', 'প্রত্যাখ্যাত')
                              : tx('Pending', 'অপেক্ষমাণ')}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-700">
                        <span className="font-medium">{app.leaveType}</span> ·{' '}
                        <span className="font-mono-num text-slate-500">
                          {app.fromDate} → {app.toDate}
                        </span>
                      </div>
                      {app.reason && <div className="text-[11px] text-slate-600 break-words">{app.reason}</div>}
                      {canEdit && (
                        <div className="flex flex-wrap items-center gap-3 pt-1">
                          {app.status !== 'approved' && (
                            <button
                              type="button"
                              disabled={savingLeave}
                              onClick={() => handleUpdateLeaveStatus(app.id, 'approved')}
                              className="text-emerald-700 hover:underline font-semibold"
                            >
                              {tx('Approve', 'অনুমোদন')}
                            </button>
                          )}
                          {app.status !== 'rejected' && (
                            <button
                              type="button"
                              disabled={savingLeave}
                              onClick={() => handleUpdateLeaveStatus(app.id, 'rejected')}
                              className="text-amber-700 hover:underline font-semibold"
                            >
                              {tx('Reject', 'প্রত্যাখ্যান')}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={savingLeave}
                            onClick={() => handleDeleteLeaveApp(app.id)}
                            className="text-rose-600 hover:text-rose-800 inline-flex items-center gap-1 ml-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{tx('Delete', 'মুছুন')}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2.5 px-4">{tx('Student', 'শিক্ষার্থী')}</th>
                        <th className="py-2.5 px-4">{tx('Type & Dates', 'ধরন ও তারিখ')}</th>
                        <th className="py-2.5 px-4">{tx('Reason', 'কারণ')}</th>
                        <th className="py-2.5 px-4">{tx('Status', 'অবস্থা')}</th>
                        {canEdit && <th className="py-2.5 px-4 text-right">{tx('Actions', 'কার্যক্রম')}</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredApplications.map((app) => (
                        <tr key={app.id} className="hover:bg-slate-50/60">
                          <td className="py-2.5 px-4">
                            <div className="font-semibold text-slate-900">{app.studentName}</div>
                            <div className="text-[11px] text-slate-500 font-mono-num">
                              {app.studentCode} · {app.className} ({app.section})
                            </div>
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="font-medium text-slate-800">{app.leaveType}</div>
                            <div className="text-[11px] text-slate-500 font-mono-num">
                              {app.fromDate} → {app.toDate}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-slate-600 max-w-xs truncate">{app.reason}</td>
                          <td className="py-2.5 px-4 capitalize font-semibold">
                            <span
                              className={
                                app.status === 'approved'
                                  ? 'text-emerald-700'
                                  : app.status === 'rejected'
                                    ? 'text-rose-700'
                                    : 'text-amber-700'
                              }
                            >
                              {app.status === 'approved'
                                ? tx('Approved', 'অনুমোদিত')
                                : app.status === 'rejected'
                                  ? tx('Rejected', 'প্রত্যাখ্যাত')
                                  : tx('Pending', 'অপেক্ষমাণ')}
                            </span>
                          </td>
                          {canEdit && (
                            <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-2">
                              {app.status !== 'approved' && (
                                <button
                                  type="button"
                                  disabled={savingLeave}
                                  onClick={() => handleUpdateLeaveStatus(app.id, 'approved')}
                                  className="text-emerald-700 hover:underline font-semibold"
                                >
                                  {tx('Approve', 'অনুমোদন')}
                                </button>
                              )}
                              {app.status !== 'rejected' && (
                                <button
                                  type="button"
                                  disabled={savingLeave}
                                  onClick={() => handleUpdateLeaveStatus(app.id, 'rejected')}
                                  className="text-amber-700 hover:underline font-semibold"
                                >
                                  {tx('Reject', 'প্রত্যাখ্যান')}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={savingLeave}
                                onClick={() => handleDeleteLeaveApp(app.id)}
                                className="text-rose-600 hover:text-rose-800 inline-flex items-center align-middle"
                                aria-label={tx('Delete application', 'আবেদন মুছুন')}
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
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {canEdit && (
            <form
              onSubmit={handleAddLeaveType}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5 h-fit"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <ClipboardList className="w-4 h-4 text-[#2563eb]" />
                <span>{tx('Add Leave Category', 'ছুটির ধরন যোগ করুন')}</span>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {tx('Leave Type Name', 'ছুটির ধরনের নাম')}
                </label>
                <input
                  type="text"
                  value={newTypeName}
                  onChange={(e) => setNewTypeName(e.target.value)}
                  placeholder={tx('e.g., Medical Leave, Study Tour', 'যেমন: অসুস্থতা জনিত ছুটি, শিক্ষা সফর')}
                  required
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {tx('Max Allowed Days / Year', 'সর্বোচ্চ অনুমোদিত দিন / বছর')}
                </label>
                <input
                  type="text" inputMode="decimal" data-en-num="dec" lang="en"
                  min={1}
                  max={365}
                  value={newTypeMaxDays}
                  onChange={(e) => setNewTypeMaxDays(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
                />
              </div>
              <button
                type="submit"
                disabled={savingLeave}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{tx('Add Leave Type', 'ধরন যোগ করুন')}</span>
              </button>
            </form>
          )}

          <div
            className={`${
              canEdit ? '' : 'lg:col-span-2'
            } bg-white border border-slate-200 rounded-xl overflow-hidden`}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 text-xs font-bold text-slate-900">
              {tx('Configured Leave Types', 'নির্ধারিত ছুটির ধরনসমূহ')} ({leaveTypes.length.toLocaleString('en-US')})
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">{tx('Type Name', 'ধরনের নাম')}</th>
                  <th className="py-2.5 px-4 text-right">{tx('Max Days', 'সর্বোচ্চ দিন')}</th>
                  {canEdit && <th className="py-2.5 px-4 text-right">{tx('Remove', 'মুছুন')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {leaveTypes.map((lt) => (
                  <tr key={lt.id}>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{lt.name}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-slate-700">
                      {lt.maxDays.toLocaleString('en-US')}
                    </td>
                    {canEdit && (
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          disabled={savingLeave}
                          onClick={() => handleDeleteLeaveType(lt.id)}
                          className="text-rose-600 hover:text-rose-800 inline-flex items-center"
                          aria-label={tx(`Remove ${lt.name}`, `${lt.name} মুছুন`)}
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
        </div>
      )}
    </div>
  );
};
