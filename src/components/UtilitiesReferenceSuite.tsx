import React, { useEffect, useMemo, useState } from 'react';
import {
  isValidPhone11,
  sanitizeNameOnly,
  sanitizePhoneInput,
} from '../lib/inputValidation';
import {
  BookOpen,
  CalendarClock,
  CalendarRange,
  Check,
  ClipboardCheck,
  CreditCard,
  Download,
  FileSpreadsheet,
  FileText,
  IdCard,
  Plus,
  Printer,
  Receipt,
  Save,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import {
  countSmsParts,
  getSmsLogs,
  saveSmsConfig,
} from '../services/utilitiesService';
import type {
  AcademicMasterPayload,
  ExamSetupPayload,
  Institute,
  LayoutConfigPayload,
  RoutineConfigPayload,
  SmsConfigPayload,
  SmsLogEntry,
  SmsPhoneBookEntry,
  SmsPurchaseRecord,
  SmsTemplateItem,
  StaffMemberRecord,
  StudentRecord,
} from '../types/portal';

export type UtilitiesReferenceMode =
  | 'rt-rep-student'
  | 'rt-rep-hr'
  | 'rt-rep-exam'
  | 'ly-hr-id'
  | 'ly-seat-card'
  | 'msg-tpl-general'
  | 'msg-tpl-custom'
  | 'msg-phonebook'
  | 'msg-purchase-sms'
  | 'msg-rep-sent'
  | 'msg-rep-purchase';

interface UtilitiesReferenceSuiteProps {
  mode: UtilitiesReferenceMode;
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  examSetup: ExamSetupPayload;
  students: StudentRecord[];
  staff: StaffMemberRecord[];
  routineConfig: RoutineConfigPayload;
  layoutConfig: LayoutConfigPayload;
  smsConfig: SmsConfigPayload;
  onSmsConfigUpdated: (cfg: SmsConfigPayload) => void;
  onNavigate?: (screen: 'rt-create-class' | 'rt-create-exam' | 'msg-send-notification') => void;
}

const WEEK_DAYS = [
  'Saturday',
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
];

const WEEK_DAYS_BN: Record<string, string> = {
  Saturday: 'শনিবার',
  Sunday: 'রবিবার',
  Monday: 'সোমবার',
  Tuesday: 'মঙ্গলবার',
  Wednesday: 'বুধবার',
  Thursday: 'বৃহস্পতিবার',
};

const PHONEBOOK_GROUPS = [
  'Guardian',
  'Committee / SMC',
  'Teacher / Staff',
  'Vendor / Office',
  'VIP / Guest',
  'General',
];

const PAYMENT_METHODS = ['bKash', 'Nagad', 'Rocket', 'Bank Transfer', 'Cash'];

function exportCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (val: string | number) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function getInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');
}

export const UtilitiesReferenceSuite: React.FC<UtilitiesReferenceSuiteProps> = ({
  mode,
  institute,
  currentUid,
  canEdit,
  masterConfig,
  examSetup,
  students,
  staff,
  routineConfig,
  layoutConfig,
  smsConfig,
  onSmsConfigUpdated,
  onNavigate,
}) => {
  const { lang } = useLanguage();
  const bn = lang === 'bn';
  const activeYear = masterConfig.activeYear || masterConfig.academicYears[0] || '2026';

  // Common academic filters
  const [academicYear, setAcademicYear] = useState(activeYear);
  const [department, setDepartment] = useState(masterConfig.departments[0] || '');
  const [className, setClassName] = useState(masterConfig.classes[0] || '');
  const [shift, setShift] = useState(masterConfig.shifts[0] || 'Day');
  const [section, setSection] = useState(masterConfig.sections[0] || 'A');
  const [selectedTeacher, setSelectedTeacher] = useState<string>('ALL');
  const [selectedExamId, setSelectedExamId] = useState(examSetup.exams[0]?.id || '');

  // HR ID card states
  const [hrSearch, setHrSearch] = useState('');
  const [hrDeptFilter, setHrDeptFilter] = useState('ALL');
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);

  // Seat card states
  const [seatHallName, setSeatHallName] = useState('Hall-101');
  const [seatStartNo, setSeatStartNo] = useState(1);
  const [seatSearch, setSeatSearch] = useState('');

  // SMS Template states
  const [tplTitle, setTplTitle] = useState('');
  const [tplBody, setTplBody] = useState('');
  const [editingTplId, setEditingTplId] = useState<string | null>(null);

  // Phone Book states
  const [pbName, setPbName] = useState('');
  const [pbPhone, setPbPhone] = useState('');
  const [pbGroup, setPbGroup] = useState(PHONEBOOK_GROUPS[0]);
  const [pbNote, setPbNote] = useState('');
  const [pbFilterGroup, setPbFilterGroup] = useState('ALL');
  const [pbSearch, setPbSearch] = useState('');

  // Purchase SMS states
  const [purChannel, setPurChannel] = useState<'non-masking' | 'masking'>('non-masking');
  const [purQuantity, setPurQuantity] = useState(1000);
  const [purMethod, setPurMethod] = useState(PAYMENT_METHODS[0]);
  const [purTrxRef, setPurTrxRef] = useState('');
  const [purNote, setPurNote] = useState('');
  const [purStatusFilter, setPurStatusFilter] = useState<'all' | 'pending' | 'approved'>('all');

  // Sent SMS report states
  const [smsLogs, setSmsLogs] = useState<SmsLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logChannelFilter, setLogChannelFilter] = useState<'all' | 'masking' | 'non-masking'>('all');
  const [logSearch, setLogSearch] = useState('');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setFeedback(null);
    setEditingTplId(null);
    setTplTitle('');
    setTplBody('');
  }, [mode]);

  useEffect(() => {
    if (mode !== 'msg-rep-sent') return;
    let cancelled = false;
    setLoadingLogs(true);
    getSmsLogs(institute.id, academicYear)
      .then((docData) => {
        if (!cancelled) setSmsLogs(docData.logs || []);
      })
      .catch(() => {
        if (!cancelled) setSmsLogs([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingLogs(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, institute.id, academicYear]);

  const activeStaff = useMemo(() => staff.filter((s) => s.status === 'active'), [staff]);
  const activeStudents = useMemo(() => students.filter((s) => s.status === 'active'), [students]);

  const persistSmsConfig = async (next: SmsConfigPayload, okText: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await saveSmsConfig(institute.id, currentUid, next);
      onSmsConfigUpdated(next);
      setFeedback({ type: 'ok', text: okText });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save SMS configuration.',
      });
    } finally {
      setBusy(false);
    }
  };

  // ==================== 1. STUDENT CLASS ROUTINE REPORT ====================
  if (mode === 'rt-rep-student') {
    const filteredSlots = routineConfig.classSlots.filter(
      (slot) =>
        (!academicYear || slot.academicYear === academicYear) &&
        (!department || slot.department === department) &&
        (!className || slot.className === className) &&
        (!shift || slot.shift === shift) &&
        (!section || slot.section === section)
    );

    const uniqueTimes = Array.from(
      new Set(filteredSlots.map((s) => `${s.startTime} - ${s.endTime}`))
    ).sort();

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
                <CalendarRange className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {bn ? 'শিক্ষার্থী ক্লাস রুটিন রিপোর্ট' : 'Student Class Routine Report'}
                </h2>
                <p className="text-xs text-slate-500">
                  {bn
                    ? 'শ্রেণি, শিফট ও শাখা অনুযায়ী সাপ্তাহিক ক্লাস রুটিন প্রিন্ট বা এক্সপোর্ট করুন'
                    : 'Filter, print, or export weekly class timetable by class, shift, and section'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('rt-create-class')}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  {bn ? 'রুটিন এডিট' : 'Edit Routine'}
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  exportCsv(
                    `student-routine-${className}-${section}.csv`,
                    ['Day', 'Start', 'End', 'Subject', 'Code', 'Teacher', 'Room'],
                    filteredSlots.map((s) => [
                      s.dayOfWeek,
                      s.startTime,
                      s.endTime,
                      s.subjectName,
                      s.subjectCode,
                      s.teacherName,
                      s.roomNo,
                    ])
                  )
                }
                disabled={filteredSlots.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8] hover:bg-[#dbeafe] disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
              >
                <Printer className="w-3.5 h-3.5" />
                {bn ? 'প্রিন্ট করুন' : 'Print'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'শিক্ষাবর্ষ' : 'Year'}
              </label>
              <select
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {masterConfig.academicYears.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'বিভাগ' : 'Department'}
              </label>
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="">{bn ? 'সকল বিভাগ' : 'All'}</option>
                {masterConfig.departments.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'শ্রেণি' : 'Class'}
              </label>
              <select
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {masterConfig.classes.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'শিফট' : 'Shift'}
              </label>
              <select
                value={shift}
                onChange={(e) => setShift(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {masterConfig.shifts.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'শাখা' : 'Section'}
              </label>
              <select
                value={section}
                onChange={(e) => setSection(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {masterConfig.sections.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 print:border-0 print:p-0">
          <div className="text-center border-b border-slate-200 pb-3 mb-4">
            <h3 className="text-lg font-bold text-[#1e40af]">{institute.name}</h3>
            {institute.address && <p className="text-xs text-slate-500">{institute.address}</p>}
            <p className="text-sm font-semibold text-slate-800 mt-1">
              {bn ? 'সাপ্তাহিক ক্লাস রুটিন' : 'Weekly Class Routine'} — {academicYear}
            </p>
            <p className="text-xs text-slate-600 mt-0.5">
              {className} · {shift} · {bn ? 'শাখা' : 'Section'}: {section}
              {department ? ` · ${department}` : ''}
            </p>
          </div>

          {filteredSlots.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              {bn
                ? 'এই শ্রেণি/শাখার জন্য এখনো কোনো ক্লাস রুটিন যোগ করা হয়নি।'
                : 'No class routine periods found for the selected filter.'}
            </div>
          ) : (
            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full text-xs border-collapse border border-slate-200">
                <thead>
                  <tr className="bg-[#eff6ff] text-[#1e40af]">
                    <th className="border border-slate-200 px-3 py-2 text-left font-bold w-28">
                      {bn ? 'বার / সময়' : 'Day / Time'}
                    </th>
                    {uniqueTimes.map((t) => (
                      <th key={t} className="border border-slate-200 px-3 py-2 text-center font-bold tabular-nums">
                        {t}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {WEEK_DAYS.map((day) => (
                    <tr key={day} className="hover:bg-slate-50/70">
                      <td className="border border-slate-200 px-3 py-2.5 font-semibold text-slate-800 bg-slate-50">
                        {bn ? WEEK_DAYS_BN[day] || day : day}
                      </td>
                      {uniqueTimes.map((timeKey) => {
                        const cell = filteredSlots.filter(
                          (s) => s.dayOfWeek === day && `${s.startTime} - ${s.endTime}` === timeKey
                        );
                        return (
                          <td key={timeKey} className="border border-slate-200 px-2.5 py-2 text-center align-top">
                            {cell.length === 0 ? (
                              <span className="text-slate-300">—</span>
                            ) : (
                              cell.map((slot) => (
                                <div key={slot.id} className="space-y-0.5">
                                  <div className="font-bold text-slate-900">{slot.subjectName}</div>
                                  {slot.teacherName && (
                                    <div className="text-[11px] text-[#2563eb]">{slot.teacherName}</div>
                                  )}
                                  {slot.roomNo && (
                                    <div className="text-[10px] text-slate-500">
                                      {bn ? 'কক্ষ' : 'Room'}: {slot.roomNo}
                                    </div>
                                  )}
                                </div>
                              ))
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-8 pt-4 flex flex-col sm:flex-row print:flex-row items-center sm:items-end print:items-end justify-between gap-4 sm:gap-2 print:gap-2 text-xs text-slate-600 print:flex">
            <div>{bn ? 'প্রকাশের তারিখ' : 'Printed'}: {new Date().toLocaleDateString()}</div>
            <div className="text-center border-t border-slate-400 pt-1 px-6 font-semibold text-slate-800">
              {layoutConfig.principalTitle || (bn ? 'অধ্যক্ষ / প্রধান শিক্ষক' : 'Principal / Head Teacher')}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==================== 2. HR / TEACHER ROUTINE REPORT ====================
  if (mode === 'rt-rep-hr') {
    const teacherNames = Array.from(
      new Set([
        ...activeStaff.map((s) => s.name),
        ...routineConfig.classSlots.map((s) => s.teacherName).filter(Boolean),
      ])
    ).sort();

    const slots = routineConfig.classSlots
      .filter(
        (s) =>
          (!academicYear || s.academicYear === academicYear) &&
          (selectedTeacher === 'ALL' || s.teacherName === selectedTeacher)
      )
      .sort((a, b) => {
        const dA = WEEK_DAYS.indexOf(a.dayOfWeek);
        const dB = WEEK_DAYS.indexOf(b.dayOfWeek);
        if (dA !== dB) return dA - dB;
        return a.startTime.localeCompare(b.startTime);
      });

    const loadByTeacher = teacherNames.map((name) => ({
      name,
      count: routineConfig.classSlots.filter(
        (s) => (!academicYear || s.academicYear === academicYear) && s.teacherName === name
      ).length,
    }));

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {bn ? 'শিক্ষক / এইচআর রুটিন রিপোর্ট' : 'HR / Teacher Routine Report'}
                </h2>
                <p className="text-xs text-slate-500">
                  {bn
                    ? 'শিক্ষকভিত্তিক সাপ্তাহিক পিরিয়ড তালিকা ও মোট ক্লাস লোড দেখুন'
                    : 'View teacher-wise weekly assigned periods and total weekly teaching load'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  exportCsv(
                    `hr-routine-${selectedTeacher === 'ALL' ? 'all' : selectedTeacher}.csv`,
                    ['Teacher', 'Day', 'Time', 'Class', 'Shift', 'Section', 'Subject', 'Room'],
                    slots.map((s) => [
                      s.teacherName || 'Unassigned',
                      s.dayOfWeek,
                      `${s.startTime}-${s.endTime}`,
                      s.className,
                      s.shift,
                      s.section,
                      s.subjectName,
                      s.roomNo,
                    ])
                  )
                }
                disabled={slots.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8] hover:bg-[#dbeafe] disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
              >
                <Printer className="w-3.5 h-3.5" />
                {bn ? 'প্রিন্ট করুন' : 'Print'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'শিক্ষাবর্ষ' : 'Academic Year'}
              </label>
              <select
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {masterConfig.academicYears.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'শিক্ষক নির্বাচন করুন' : 'Select Teacher'}
              </label>
              <select
                value={selectedTeacher}
                onChange={(e) => setSelectedTeacher(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="ALL">{bn ? 'সকল শিক্ষক' : 'All Teachers'}</option>
                {loadByTeacher.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name} ({t.count} {bn ? 'পিরিয়ড' : 'periods/wk'})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 print:hidden">
          <div className="bg-white rounded-xl border border-slate-200 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500">
              {bn ? 'মোট পিরিয়ড (সাপ্তাহিক)' : 'Total Weekly Periods'}
            </div>
            <div className="text-2xl font-bold text-[#1e40af] tabular-nums mt-1">{slots.length}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500">
              {bn ? 'সক্রিয় শিক্ষক' : 'Active Staff'}
            </div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{activeStaff.length}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3.5 col-span-2 sm:col-span-1">
            <div className="text-[11px] font-semibold text-slate-500">
              {bn ? 'নির্বাচিত' : 'Viewing'}
            </div>
            <div className="text-sm font-bold text-slate-900 truncate mt-2">
              {selectedTeacher === 'ALL' ? (bn ? 'সকল শিক্ষক' : 'All Teachers') : selectedTeacher}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 print:border-0 print:p-0">
          <div className="text-center border-b border-slate-200 pb-3 mb-4">
            <h3 className="text-lg font-bold text-[#1e40af]">{institute.name}</h3>
            <p className="text-sm font-semibold text-slate-800 mt-0.5">
              {bn ? 'শিক্ষক ক্লাস রুটিন' : 'Teacher Class Routine'} — {academicYear}
            </p>
            <p className="text-xs text-slate-600">
              {selectedTeacher === 'ALL'
                ? bn ? 'সকল শিক্ষকের সমন্বিত সময়সূচি' : 'All Teachers Master Schedule'
                : `${bn ? 'শিক্ষক' : 'Teacher'}: ${selectedTeacher} · ${slots.length} ${bn ? 'টি পিরিয়ড' : 'periods/week'}`}
            </p>
          </div>

          {slots.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              {bn ? 'কোনো নির্ধারিত ক্লাস পিরিয়ড পাওয়া যায়নি।' : 'No assigned periods found.'}
            </div>
          ) : (
            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full text-xs border-collapse border border-slate-200">
                <thead>
                  <tr className="bg-[#eff6ff] text-[#1e40af]">
                    <th className="border border-slate-200 px-3 py-2 text-left font-bold">#</th>
                    <th className="border border-slate-200 px-3 py-2 text-left font-bold">{bn ? 'বার' : 'Day'}</th>
                    <th className="border border-slate-200 px-3 py-2 text-left font-bold">{bn ? 'সময়' : 'Time'}</th>
                    <th className="border border-slate-200 px-3 py-2 text-left font-bold">{bn ? 'শিক্ষক' : 'Teacher'}</th>
                    <th className="border border-slate-200 px-3 py-2 text-left font-bold">{bn ? 'শ্রেণি / শাখা' : 'Class / Section'}</th>
                    <th className="border border-slate-200 px-3 py-2 text-left font-bold">{bn ? 'বিষয়' : 'Subject'}</th>
                    <th className="border border-slate-200 px-3 py-2 text-center font-bold">{bn ? 'কক্ষ' : 'Room'}</th>
                  </tr>
                </thead>
                <tbody>
                  {slots.map((s, idx) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="border border-slate-200 px-3 py-2 tabular-nums text-slate-500">{idx + 1}</td>
                      <td className="border border-slate-200 px-3 py-2 font-semibold text-slate-800">
                        {bn ? WEEK_DAYS_BN[s.dayOfWeek] || s.dayOfWeek : s.dayOfWeek}
                      </td>
                      <td className="border border-slate-200 px-3 py-2 tabular-nums">
                        {s.startTime} - {s.endTime}
                      </td>
                      <td className="border border-slate-200 px-3 py-2 font-medium text-[#1d4ed8]">
                        {s.teacherName || '—'}
                      </td>
                      <td className="border border-slate-200 px-3 py-2">
                        {s.className} ({s.shift} / {s.section})
                      </td>
                      <td className="border border-slate-200 px-3 py-2 font-semibold text-slate-900">
                        {s.subjectName}
                      </td>
                      <td className="border border-slate-200 px-3 py-2 text-center tabular-nums">
                        {s.roomNo || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== 3. EXAM ROUTINE REPORT ====================
  if (mode === 'rt-rep-exam') {
    const selectedExam = examSetup.exams.find((e) => e.id === selectedExamId);
    const examSlots = routineConfig.examSlots
      .filter(
        (slot) =>
          (!academicYear || slot.academicYear === academicYear) &&
          (!selectedExamId || slot.examId === selectedExamId) &&
          (!className || slot.className === className)
      )
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
                <CalendarClock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {bn ? 'পরীক্ষার রুটিন রিপোর্ট' : 'Exam Routine Report'}
                </h2>
                <p className="text-xs text-slate-500">
                  {bn
                    ? 'পরীক্ষা ও শ্রেণি অনুযায়ী প্রিন্টযোগ্য সময়সূচি'
                    : 'Chronological printable examination schedule by exam and class'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('rt-create-exam')}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  {bn ? 'রুটিন এডিট' : 'Edit Exam Routine'}
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  exportCsv(
                    `exam-routine-${className || 'all'}.csv`,
                    ['Date', 'Time', 'Exam', 'Class', 'Subject', 'Code', 'Room', 'Invigilator'],
                    examSlots.map((s) => [
                      s.date,
                      `${s.startTime}-${s.endTime}`,
                      s.examTitle,
                      s.className,
                      s.subjectName,
                      s.subjectCode,
                      s.roomNo,
                      s.invigilatorName,
                    ])
                  )
                }
                disabled={examSlots.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8] hover:bg-[#dbeafe] disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
              >
                <Printer className="w-3.5 h-3.5" />
                {bn ? 'প্রিন্ট করুন' : 'Print'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'শিক্ষাবর্ষ' : 'Year'}
              </label>
              <select
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {masterConfig.academicYears.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'পরীক্ষা' : 'Exam'}
              </label>
              <select
                value={selectedExamId}
                onChange={(e) => setSelectedExamId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="">{bn ? 'সকল পরীক্ষা' : 'All Exams'}</option>
                {examSetup.exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>{ex.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'শ্রেণি' : 'Class'}
              </label>
              <select
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="">{bn ? 'সকল শ্রেণি' : 'All Classes'}</option>
                {masterConfig.classes.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 print:border-0 print:p-0">
          <div className="text-center border-b border-slate-200 pb-3 mb-4">
            <h3 className="text-lg font-bold text-[#1e40af]">{institute.name}</h3>
            {institute.address && <p className="text-xs text-slate-500">{institute.address}</p>}
            <p className="text-sm font-semibold text-slate-800 mt-1">
              {selectedExam ? selectedExam.title : bn ? 'পরীক্ষার সময়সূচি' : 'Examination Schedule'} — {academicYear}
            </p>
            {className && <p className="text-xs text-slate-600">{bn ? 'শ্রেণি' : 'Class'}: {className}</p>}
          </div>

          {examSlots.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              {bn ? 'কোনো পরীক্ষার রুটিন পাওয়া যায়নি।' : 'No exam routine entries found.'}
            </div>
          ) : (
            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full text-xs border-collapse border border-slate-200">
                <thead>
                  <tr className="bg-[#eff6ff] text-[#1e40af]">
                    <th className="border border-slate-200 px-3 py-2 text-left font-bold">#</th>
                    <th className="border border-slate-200 px-3 py-2 text-left font-bold">{bn ? 'তারিখ' : 'Date'}</th>
                    <th className="border border-slate-200 px-3 py-2 text-left font-bold">{bn ? 'সময়' : 'Time'}</th>
                    <th className="border border-slate-200 px-3 py-2 text-left font-bold">{bn ? 'শ্রেণি' : 'Class'}</th>
                    <th className="border border-slate-200 px-3 py-2 text-left font-bold">{bn ? 'বিষয়' : 'Subject'}</th>
                    <th className="border border-slate-200 px-3 py-2 text-center font-bold">{bn ? 'কক্ষ/হল' : 'Room/Hall'}</th>
                    <th className="border border-slate-200 px-3 py-2 text-left font-bold">{bn ? 'পরিদর্শক' : 'Invigilator'}</th>
                  </tr>
                </thead>
                <tbody>
                  {examSlots.map((slot, idx) => (
                    <tr key={slot.id} className="hover:bg-slate-50">
                      <td className="border border-slate-200 px-3 py-2 tabular-nums text-slate-500">{idx + 1}</td>
                      <td className="border border-slate-200 px-3 py-2 font-semibold tabular-nums">{slot.date}</td>
                      <td className="border border-slate-200 px-3 py-2 tabular-nums">
                        {slot.startTime} - {slot.endTime}
                      </td>
                      <td className="border border-slate-200 px-3 py-2">{slot.className}</td>
                      <td className="border border-slate-200 px-3 py-2 font-bold text-slate-900">
                        {slot.subjectName} {slot.subjectCode ? `(${slot.subjectCode})` : ''}
                      </td>
                      <td className="border border-slate-200 px-3 py-2 text-center">{slot.roomNo || '—'}</td>
                      <td className="border border-slate-200 px-3 py-2">{slot.invigilatorName || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-8 pt-4 flex flex-col sm:flex-row print:flex-row items-center sm:items-end print:items-end justify-between gap-6 sm:gap-4 print:gap-4 text-xs text-slate-600">
            <div className="text-center border-t border-slate-400 pt-1 px-6 font-semibold text-slate-800">
              {layoutConfig.controllerTitle || (bn ? 'পরীক্ষা নিয়ন্ত্রক' : 'Controller of Examinations')}
            </div>
            <div className="text-center border-t border-slate-400 pt-1 px-6 font-semibold text-slate-800">
              {layoutConfig.principalTitle || (bn ? 'অধ্যক্ষ / প্রধান শিক্ষক' : 'Principal / Head Teacher')}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==================== 4. HR / STAFF ID CARD GENERATOR ====================
  if (mode === 'ly-hr-id') {
    const depts = Array.from(new Set(activeStaff.map((s) => s.department).filter(Boolean))).sort();
    const filteredStaff = activeStaff.filter((s) => {
      const matchDept = hrDeptFilter === 'ALL' || s.department === hrDeptFilter;
      const q = hrSearch.trim().toLowerCase();
      const matchQ =
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.employeeCode.toLowerCase().includes(q) ||
        s.designation.toLowerCase().includes(q);
      return matchDept && matchQ;
    });

    const selectedList =
      selectedStaffIds.length > 0
        ? filteredStaff.filter((s) => selectedStaffIds.includes(s.id))
        : filteredStaff;

    const toggleStaff = (id: string) =>
      setSelectedStaffIds((prev) =>
        prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
      );

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
                <IdCard className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {bn ? 'শিক্ষক ও স্টাফ আইডি কার্ড' : 'HR / Staff ID Card Generator'}
                </h2>
                <p className="text-xs text-slate-500">
                  {bn
                    ? 'শিক্ষক/স্টাফ নির্বাচন করে প্রিন্টযোগ্য আইডি কার্ড তৈরি করুন'
                    : 'Select staff members and print Royal Blue portrait ID cards'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setSelectedStaffIds(
                    selectedStaffIds.length === filteredStaff.length
                      ? []
                      : filteredStaff.map((s) => s.id)
                  )
                }
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                {selectedStaffIds.length === filteredStaff.length && filteredStaff.length > 0
                  ? bn ? 'সব বাতিল' : 'Clear Selection'
                  : bn ? 'সব নির্বাচন' : 'Select All'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                disabled={selectedList.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8] disabled:opacity-50"
              >
                <Printer className="w-3.5 h-3.5" />
                {bn ? `প্রিন্ট (${selectedList.length})` : `Print (${selectedList.length})`}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
            <div className="relative sm:col-span-2">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={hrSearch}
                onChange={(e) => setHrSearch(e.target.value)}
                placeholder={bn ? 'নাম, আইডি বা পদবি খুঁজুন...' : 'Search by name, code, designation...'}
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>
            <select
              value={hrDeptFilter}
              onChange={(e) => setHrDeptFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="ALL">{bn ? 'সকল বিভাগ' : 'All Departments'}</option>
              {depts.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pt-1">
            {filteredStaff.map((st) => {
              const checked = selectedStaffIds.includes(st.id);
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => toggleStaff(st.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors ${
                    checked
                      ? 'bg-[#2563eb] text-white border-[#2563eb]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-[#eff6ff]'
                  }`}
                >
                  {checked && <Check className="w-3 h-3" />}
                  {st.name} ({st.employeeCode})
                </button>
              );
            })}
          </div>
        </div>

        {selectedList.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-sm text-slate-500">
            {bn ? 'কোনো সক্রিয় শিক্ষক/স্টাফ পাওয়া যায়নি।' : 'No active staff members found.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 print:grid-cols-3 print:gap-4">
            {selectedList.map((st) => (
              <div
                key={st.id}
                className="bg-white rounded-xl border-2 border-[#1d4ed8] overflow-hidden shadow-sm break-inside-avoid flex flex-col justify-between"
              >
                <div className="bg-gradient-to-r from-[#1e40af] to-[#2563eb] text-white px-4 py-3 text-center">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-100">
                    {bn ? 'স্টাফ পরিচয়পত্র' : 'STAFF IDENTITY CARD'}
                  </div>
                  <div className="text-sm font-bold leading-tight mt-0.5">{institute.name}</div>
                  {layoutConfig.motto && (
                    <div className="text-[10px] text-blue-100/90 mt-0.5 truncate">{layoutConfig.motto}</div>
                  )}
                </div>

                <div className="p-4 text-center space-y-3">
                  <div className="w-20 h-20 mx-auto rounded-full bg-[#eff6ff] border-2 border-[#2563eb] flex items-center justify-center overflow-hidden text-xl font-bold text-[#1e40af]">
                    {st.photoDataUrl ? (
                      <img src={st.photoDataUrl} alt={st.name} className="w-full h-full object-cover" />
                    ) : (
                      getInitials(st.name)
                    )}
                  </div>
                  <div>
                    <div className="text-base font-bold text-slate-900 leading-tight">{st.name}</div>
                    <div className="text-xs font-semibold text-[#2563eb] mt-0.5">{st.designation}</div>
                  </div>
                  <div className="text-left text-[11px] space-y-1 border-t border-slate-100 pt-2.5 text-slate-700">
                    <div className="flex justify-between">
                      <span className="text-slate-500">{bn ? 'আইডি নং' : 'ID No'}:</span>
                      <span className="font-bold tabular-nums">{st.employeeCode}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">{bn ? 'বিভাগ' : 'Dept'}:</span>
                      <span className="font-medium">{st.department || 'General'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">{bn ? 'মোবাইল' : 'Phone'}:</span>
                      <span className="font-medium tabular-nums">{st.phone || '—'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">{bn ? 'রক্তের গ্রুপ' : 'Blood'}:</span>
                      <span className="font-bold text-red-600">{st.bloodGroup || '—'}</span>
                    </div>
                  </div>
                </div>

                <div className="bg-slate-50 border-t border-slate-200 px-4 py-2 flex flex-wrap items-end justify-between gap-2 text-[10px]">
                  <span className="text-slate-500">
                    {layoutConfig.validYearText || `Valid: ${activeYear}`}
                  </span>
                  <span className="font-semibold text-slate-800 border-t border-slate-400 pt-0.5 px-2">
                    {layoutConfig.principalTitle || 'Principal'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ==================== 5. EXAM SEAT PLAN CARD GENERATOR ====================
  if (mode === 'ly-seat-card') {
    const selectedExam = examSetup.exams.find((e) => e.id === selectedExamId);
    const filteredStudents = activeStudents
      .filter((s) => {
        const matchAcademic =
          (!academicYear || s.academicYear === academicYear) &&
          (!className || s.className === className) &&
          (!shift || s.shift === shift) &&
          (!section || s.section === section);
        const q = seatSearch.trim().toLowerCase();
        const matchQ =
          !q ||
          s.name.toLowerCase().includes(q) ||
          s.roll.toLowerCase().includes(q) ||
          s.studentCode.toLowerCase().includes(q);
        return matchAcademic && matchQ;
      })
      .sort((a, b) => Number(a.roll || 0) - Number(b.roll || 0));

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
                <ClipboardCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {bn ? 'পরীক্ষার সিট প্ল্যান কার্ড' : 'Exam Seat Card Generator'}
                </h2>
                <p className="text-xs text-slate-500">
                  {bn
                    ? 'হল/রুম নম্বর ও শুরুর সিট নম্বর দিয়ে শিক্ষার্থীদের সিট কার্ড প্রিন্ট করুন'
                    : 'Generate 2-column printable desk seat cards for examinations'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={filteredStudents.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8] disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              {bn ? `সিট কার্ড প্রিন্ট (${filteredStudents.length})` : `Print Cards (${filteredStudents.length})`}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'পরীক্ষা' : 'Exam'}
              </label>
              <select
                value={selectedExamId}
                onChange={(e) => setSelectedExamId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {examSetup.exams.length === 0 && <option value="">Term Exam</option>}
                {examSetup.exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>{ex.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'শ্রেণি' : 'Class'}
              </label>
              <select
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {masterConfig.classes.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'শিফট' : 'Shift'}
              </label>
              <select
                value={shift}
                onChange={(e) => setShift(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {masterConfig.shifts.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'শাখা' : 'Section'}
              </label>
              <select
                value={section}
                onChange={(e) => setSection(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {masterConfig.sections.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'হল / কক্ষ' : 'Hall / Room'}
              </label>
              <input
                type="text"
                value={seatHallName}
                onChange={(e) => setSeatHallName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'শুরুর সিট নং' : 'Start Seat #'}
              </label>
              <input
                type="text" inputMode="decimal" data-en-num="dec" lang="en"
                min={1}
                value={seatStartNo}
                onChange={(e) => setSeatStartNo(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
          </div>

          <div className="mt-3 relative w-full sm:max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={seatSearch}
              onChange={(e) => setSeatSearch(e.target.value)}
              placeholder={bn ? 'নাম বা রোল খুঁজুন...' : 'Filter by student name or roll...'}
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
            />
          </div>
        </div>

        {filteredStudents.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-sm text-slate-500">
            {bn ? 'নির্বাচিত শ্রেণিতে কোনো শিক্ষার্থী পাওয়া যায়নি।' : 'No students found for the selected class/section.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 print:grid-cols-2 print:gap-3">
            {filteredStudents.map((stu, idx) => (
              <div
                key={stu.id}
                className="bg-white border-2 border-dashed border-[#2563eb] rounded-lg p-3.5 break-inside-avoid"
              >
                <div className="flex items-start justify-between border-b border-slate-200 pb-2 mb-2.5">
                  <div>
                    <div className="text-xs font-bold text-[#1e40af]">{institute.name}</div>
                    <div className="text-[11px] font-semibold text-slate-700">
                      {selectedExam?.title || (bn ? 'টার্ম পরীক্ষা' : 'Term Examination')} — {academicYear}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">
                      {bn ? 'সিট নং' : 'SEAT NO'}
                    </div>
                    <div className="text-base font-extrabold text-[#2563eb] tabular-nums leading-none">
                      {String(seatStartNo + idx).padStart(2, '0')}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-y-1 text-xs">
                  <div className="col-span-2">
                    <span className="text-slate-500">{bn ? 'নাম' : 'Name'}: </span>
                    <span className="font-bold text-slate-900">{stu.name}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">{bn ? 'রোল' : 'Roll'}: </span>
                    <span className="font-bold tabular-nums text-[#1e40af]">{stu.roll}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">{bn ? 'আইডি' : 'ID'}: </span>
                    <span className="font-medium tabular-nums">{stu.studentCode}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">{bn ? 'শ্রেণি' : 'Class'}: </span>
                    <span className="font-medium">{stu.className} ({stu.section})</span>
                  </div>
                  <div>
                    <span className="text-slate-500">{bn ? 'হল/কক্ষ' : 'Room'}: </span>
                    <span className="font-semibold text-slate-800">{seatHallName || '—'}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ==================== 6 & 7. GENERAL / CUSTOM SMS TEMPLATES ====================
  if (mode === 'msg-tpl-general' || mode === 'msg-tpl-custom') {
    const isCustom = mode === 'msg-tpl-custom';
    const categoryKey: 'general' | 'custom' = isCustom ? 'custom' : 'general';
    const list = smsConfig.templates.filter((t) => (t.category || 'general') === categoryKey);
    const smsMeta = countSmsParts(tplBody);

    const handleSaveTpl = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!canEdit || !tplTitle.trim() || !tplBody.trim()) return;
      let nextTemplates: SmsTemplateItem[];
      if (editingTplId) {
        nextTemplates = smsConfig.templates.map((t) =>
          t.id === editingTplId
            ? { ...t, title: tplTitle.trim(), body: tplBody.trim(), category: categoryKey }
            : t
        );
      } else {
        nextTemplates = [
          ...smsConfig.templates,
          {
            id: `tpl_${Date.now().toString(36)}`,
            title: tplTitle.trim(),
            body: tplBody.trim(),
            category: categoryKey,
          },
        ];
      }
      await persistSmsConfig(
        { ...smsConfig, templates: nextTemplates },
        bn ? 'এসএমএস টেমপ্লেট সংরক্ষিত হয়েছে।' : 'SMS template saved.'
      );
      setTplTitle('');
      setTplBody('');
      setEditingTplId(null);
    };

    const handleDeleteTpl = async (id: string) => {
      if (!canEdit) return;
      const nextTemplates = smsConfig.templates.filter((t) => t.id !== id);
      await persistSmsConfig(
        { ...smsConfig, templates: nextTemplates },
        bn ? 'টেমপ্লেট মুছে ফেলা হয়েছে।' : 'Template deleted.'
      );
    };

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {isCustom
                    ? bn ? 'কাস্টম এসএমএস টেমপ্লেট' : 'Custom SMS Templates'
                    : bn ? 'সাধারণ এসএমএস টেমপ্লেট' : 'General SMS Templates'}
                </h2>
                <p className="text-xs text-slate-500">
                  {isCustom
                    ? bn
                      ? 'ডাইনামিক ট্যাগ ({student_name}, {roll}, {due_amount}) সহ কাস্টম বার্তা তৈরি করুন'
                      : 'Create reusable dynamic templates with tags like {student_name}, {roll}, {due_amount}'
                    : bn
                      ? 'ছুটি, নোটিশ, ফি রিমাইন্ডার বা উপস্থিতির সাধারণ এসএমএস টেমপ্লেট সংরক্ষণ করুন'
                      : 'Manage standard notice, attendance, holiday, and fee reminder SMS templates'}
                </p>
              </div>
            </div>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('msg-send-notification')}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
              >
                {bn ? 'এসএমএস পাঠান' : 'Go to Send SMS'}
              </button>
            )}
          </div>
        </div>

        {feedback && (
          <div
            className={`ip-anim-toast px-4 py-2.5 rounded-lg text-xs font-medium border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          <form
            onSubmit={handleSaveTpl}
            className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4 space-y-3 h-fit"
          >
            <h3 className="text-sm font-bold text-slate-900">
              {editingTplId
                ? bn ? 'টেমপ্লেট আপডেট করুন' : 'Edit Template'
                : bn ? 'নতুন টেমপ্লেট যোগ করুন' : 'Add New Template'}
            </h3>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'শিরোনাম' : 'Template Title'}
              </label>
              <input
                type="text"
                required
                value={tplTitle}
                onChange={(e) => setTplTitle(e.target.value)}
                placeholder={isCustom ? 'e.g., Custom Due Notice' : 'e.g., Holiday Notice'}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'মেসেজ টেক্সট' : 'Message Body'}
              </label>
              <textarea
                required
                rows={4}
                value={tplBody}
                onChange={(e) => setTplBody(e.target.value)}
                placeholder={
                  isCustom
                    ? 'Dear {student_name}, your fee due is BDT {due_amount}.'
                    : 'Dear Guardian, school will remain closed tomorrow.'
                }
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
              <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1 tabular-nums">
                <span>{tplBody.length} {bn ? 'অক্ষর' : 'chars'}</span>
                <span>{smsMeta.parts} {bn ? 'এসএমএস পার্ট' : 'SMS part(s)'}</span>
              </div>
            </div>
            {isCustom && (
              <div className="flex flex-wrap gap-1.5">
                {['{student_name}', '{roll}', '{class}', '{due_amount}', '{date}'].map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setTplBody((prev) => `${prev}${prev ? ' ' : ''}${tag}`)}
                    className="px-2 py-0.5 text-[10px] font-mono bg-[#eff6ff] text-[#1d4ed8] border border-[#bfdbfe] rounded hover:bg-[#dbeafe]"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={!canEdit || busy}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8] disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {editingTplId ? (bn ? 'আপডেট' : 'Update') : (bn ? 'সংরক্ষণ' : 'Save Template')}
              </button>
              {editingTplId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingTplId(null);
                    setTplTitle('');
                    setTplBody('');
                  }}
                  className="px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                >
                  {bn ? 'বাতিল' : 'Cancel'}
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-3 bg-white rounded-xl border border-slate-200 p-4">
            <h3 className="text-sm font-bold text-slate-900 mb-3">
              {bn ? 'সংরক্ষিত টেমপ্লেট' : 'Saved Templates'} ({list.length})
            </h3>
            {list.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                {bn ? 'এখনো কোনো টেমপ্লেট নেই।' : 'No templates in this category yet.'}
              </div>
            ) : (
              <div className="space-y-2.5">
                {list.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="border border-slate-200 rounded-lg p-3 hover:border-[#bfdbfe] transition-colors"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div className="font-bold text-xs text-slate-900">{tpl.title}</div>
                      {canEdit && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTplId(tpl.id);
                              setTplTitle(tpl.title);
                              setTplBody(tpl.body);
                            }}
                            className="px-2 py-0.5 text-[11px] font-semibold text-[#2563eb] hover:bg-[#eff6ff] rounded"
                          >
                            {bn ? 'এডিট' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTpl(tpl.id)}
                            className="p-1 text-red-600 hover:bg-red-50 rounded"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 mt-1 whitespace-pre-wrap">{tpl.body}</p>
                    <div className="text-[10px] text-slate-400 mt-1.5 tabular-nums">
                      {tpl.body.length} chars · {countSmsParts(tpl.body).parts} part(s)
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ==================== 8. PHONE BOOK ====================
  if (mode === 'msg-phonebook') {
    const entries = smsConfig.phoneBook || [];
    const filtered = entries.filter((c) => {
      const matchGrp = pbFilterGroup === 'ALL' || c.group === pbFilterGroup;
      const q = pbSearch.trim().toLowerCase();
      const matchQ =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.note.toLowerCase().includes(q);
      return matchGrp && matchQ;
    });

    const handleAddContact = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!canEdit || !pbName.trim() || !pbPhone.trim()) return;
      if (!isValidPhone11(pbPhone)) {
        setFeedback({
          type: 'err',
          text: bn
            ? 'মোবাইল নাম্বার অবশ্যই ১১ ডিজিটের হতে হবে।'
            : 'Phone number must be exactly 11 digits.',
        });
        return;
      }
      const item: SmsPhoneBookEntry = {
        id: `pb_${Date.now().toString(36)}`,
        name: pbName.trim(),
        phone: pbPhone.trim(),
        group: pbGroup,
        note: pbNote.trim(),
      };
      await persistSmsConfig(
        { ...smsConfig, phoneBook: [item, ...entries] },
        bn ? 'কন্টাক্ট ফোন বুকে যোগ হয়েছে।' : 'Contact added to phone book.'
      );
      setPbName('');
      setPbPhone('');
      setPbNote('');
    };

    const handleDeleteContact = async (id: string) => {
      if (!canEdit) return;
      await persistSmsConfig(
        { ...smsConfig, phoneBook: entries.filter((c) => c.id !== id) },
        bn ? 'কন্টাক্ট মুছে ফেলা হয়েছে।' : 'Contact removed.'
      );
    };

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {bn ? 'এসএমএস ফোন বুক' : 'SMS Phone Book'}
              </h2>
              <p className="text-xs text-slate-500">
                {bn
                  ? 'কমিটি সদস্য, অভিভাবক, অতিথি ও অফিসের গুরুত্বপূর্ণ নম্বর সংরক্ষণ করুন'
                  : 'Maintain grouped contact directory for quick SMS broadcasting'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              exportCsv(
                'sms-phonebook.csv',
                ['Name', 'Phone', 'Group', 'Note'],
                filtered.map((c) => [c.name, c.phone, c.group, c.note])
              )
            }
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8] hover:bg-[#dbeafe] disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            CSV ({filtered.length})
          </button>
        </div>

        {feedback && (
          <div
            className={`ip-anim-toast px-4 py-2.5 rounded-lg text-xs font-medium border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <form
            onSubmit={handleAddContact}
            className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 h-fit"
          >
            <h3 className="text-sm font-bold text-slate-900">
              {bn ? 'নতুন কন্টাক্ট যোগ করুন' : 'Add Contact'}
            </h3>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'নাম' : 'Full Name'}
              </label>
              <input
                type="text"
                required
                value={pbName}
                onChange={(e) => setPbName(sanitizeNameOnly(e.target.value))}
                placeholder="e.g., Md. Abdul Karim"
                className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'মোবাইল নম্বর' : 'Phone Number'}
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={11}
                required
                value={pbPhone}
                onChange={(e) => setPbPhone(sanitizePhoneInput(e.target.value))}
                placeholder="01XXXXXXXXX"
                className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'গ্রুপ' : 'Group'}
              </label>
              <select
                value={pbGroup}
                onChange={(e) => setPbGroup(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {PHONEBOOK_GROUPS.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'নোট (ঐচ্ছিক)' : 'Note (Optional)'}
              </label>
              <input
                type="text"
                value={pbNote}
                onChange={(e) => setPbNote(e.target.value)}
                placeholder={bn ? 'পদবি বা মন্তব্য' : 'Role or remark'}
                className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={!canEdit || busy}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8] disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              {bn ? 'সংরক্ষণ করুন' : 'Add to Phone Book'}
            </button>
          </form>

          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row flex-wrap gap-2">
              <div className="relative w-full sm:flex-1 sm:min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={pbSearch}
                  onChange={(e) => setPbSearch(e.target.value)}
                  placeholder={bn ? 'নাম বা নম্বর খুঁজুন...' : 'Search name or phone...'}
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
              <select
                value={pbFilterGroup}
                onChange={(e) => setPbFilterGroup(e.target.value)}
                className="w-full sm:w-auto px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="ALL">{bn ? 'সকল গ্রুপ' : 'All Groups'}</option>
                {PHONEBOOK_GROUPS.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>

            {filtered.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                {bn ? 'কোনো কন্টাক্ট পাওয়া যায়নি।' : 'No contacts found.'}
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                  {filtered.map((c) => (
                    <div key={c.id} className="p-3 flex items-start justify-between gap-2 text-xs">
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-semibold text-slate-900">{c.name}</div>
                        <div className="tabular-nums text-[#1d4ed8] font-medium">{c.phone}</div>
                        <div className="text-[11px] text-slate-500">
                          {c.group}{c.note ? ` · ${c.note}` : ''}
                        </div>
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => handleDeleteContact(c.id)}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <th className="px-3 py-2 text-left font-semibold">{bn ? 'নাম' : 'Name'}</th>
                        <th className="px-3 py-2 text-left font-semibold">{bn ? 'নম্বর' : 'Phone'}</th>
                        <th className="px-3 py-2 text-left font-semibold">{bn ? 'গ্রুপ' : 'Group'}</th>
                        <th className="px-3 py-2 text-left font-semibold">{bn ? 'নোট' : 'Note'}</th>
                        <th className="px-3 py-2 text-right font-semibold"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filtered.map((c) => (
                        <tr key={c.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2 font-semibold text-slate-900">{c.name}</td>
                          <td className="px-3 py-2 tabular-nums text-[#1d4ed8] font-medium">{c.phone}</td>
                          <td className="px-3 py-2 text-slate-600">{c.group}</td>
                          <td className="px-3 py-2 text-slate-500">{c.note || '—'}</td>
                          <td className="px-3 py-2 text-right">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => handleDeleteContact(c.id)}
                                className="p-1 text-red-600 hover:bg-red-50 rounded"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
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
      </div>
    );
  }

  // ==================== 9. PURCHASE SMS ====================
  if (mode === 'msg-purchase-sms') {
    const rate =
      purChannel === 'masking'
        ? Math.max(0.55, Number(institute.smsRate || 0.35) + 0.25)
        : Number(institute.smsRate || 0.35);
    const totalAmount = Number((purQuantity * rate).toFixed(2));
    const history = smsConfig.purchaseHistory || [];

    const handleSubmitPurchase = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!canEdit || purQuantity < 100 || !purTrxRef.trim()) return;
      const rec: SmsPurchaseRecord = {
        id: `pur_${Date.now().toString(36)}`,
        date: new Date().toISOString().slice(0, 10),
        channel: purChannel,
        quantity: purQuantity,
        rate,
        totalAmount,
        paymentMethod: purMethod,
        trxRef: purTrxRef.trim(),
        status: 'pending',
        note: purNote.trim(),
      };
      await persistSmsConfig(
        { ...smsConfig, purchaseHistory: [rec, ...history] },
        bn
          ? 'এসএমএস ক্রয়ের আবেদন জমা হয়েছে (অনুমোদনের জন্য অপেক্ষমাণ)।'
          : 'SMS purchase request submitted for approval.'
      );
      setPurTrxRef('');
      setPurNote('');
    };

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-[11px] font-semibold text-slate-500">
              {bn ? 'নন-মাস্কিং ব্যালেন্স' : 'Non-Masking Balance'}
            </div>
            <div className="text-2xl font-bold text-[#1e40af] tabular-nums mt-1">
              {(institute.smsBalanceNonMasking ?? 0).toLocaleString('en-US')} SMS
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-[11px] font-semibold text-slate-500">
              {bn ? 'মাস্কিং ব্যালেন্স' : 'Masking Balance'}
            </div>
            <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {(institute.smsBalanceMasking ?? 0).toLocaleString('en-US')} SMS
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-[11px] font-semibold text-slate-500">
              {bn ? 'বর্তমান রেট (প্রতি SMS)' : 'Standard SMS Rate'}
            </div>
            <div className="text-2xl font-bold text-emerald-700 tabular-nums mt-1">
              ৳{Number(institute.smsRate || 0.35).toFixed(2)}
            </div>
          </div>
        </div>

        {feedback && (
          <div
            className={`ip-anim-toast px-4 py-2.5 rounded-lg text-xs font-medium border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 max-w-2xl">
          <div className="flex items-center gap-2.5 mb-4">
            <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center shrink-0">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {bn ? 'এসএমএস প্যাকেজ ক্রয়' : 'Purchase SMS Credits'}
              </h2>
              <p className="text-xs text-slate-500">
                {bn
                  ? 'পরিমাণ ও পেমেন্ট ট্রানজেকশন নম্বর দিয়ে রিকোয়েস্ট পাঠান'
                  : 'Submit SMS recharge request with payment reference'}
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmitPurchase} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {bn ? 'চ্যানেল' : 'SMS Channel'}
                </label>
                <select
                  value={purChannel}
                  onChange={(e) => setPurChannel(e.target.value as 'masking' | 'non-masking')}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="non-masking">Non-Masking (৳{Number(institute.smsRate || 0.35).toFixed(2)}/SMS)</option>
                  <option value="masking">
                    Masking / Branded (৳{Math.max(0.55, Number(institute.smsRate || 0.35) + 0.25).toFixed(2)}/SMS)
                  </option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {bn ? 'এসএমএস পরিমাণ' : 'Quantity (Min 100)'}
                </label>
                <input
                  type="text" inputMode="decimal" data-en-num="dec" lang="en"
                  min={100}
                  step={100}
                  required
                  value={purQuantity}
                  onChange={(e) => setPurQuantity(Math.max(100, Number(e.target.value) || 100))}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {[500, 1000, 2500, 5000, 10000].map((qty) => (
                <button
                  key={qty}
                  type="button"
                  onClick={() => setPurQuantity(qty)}
                  className={`px-3 py-1 text-xs font-semibold rounded-lg border tabular-nums ${
                    purQuantity === qty
                      ? 'bg-[#2563eb] text-white border-[#2563eb]'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-[#eff6ff]'
                  }`}
                >
                  {qty.toLocaleString('en-US')} SMS
                </button>
              ))}
            </div>

            <div className="bg-[#eff6ff] border border-[#bfdbfe] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-[#1e40af] font-medium">
                {purQuantity.toLocaleString('en-US')} SMS × ৳{rate.toFixed(2)}
              </div>
              <div className="text-lg font-extrabold text-[#1e40af] tabular-nums">
                ৳{totalAmount.toLocaleString('en-US')}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {bn ? 'পেমেন্ট মাধ্যম' : 'Payment Method'}
                </label>
                <select
                  value={purMethod}
                  onChange={(e) => setPurMethod(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {bn ? 'ট্রানজেকশন আইডি (TrxID)' : 'Transaction Reference'}
                </label>
                <input
                  type="text"
                  required
                  value={purTrxRef}
                  onChange={(e) => setPurTrxRef(e.target.value)}
                  placeholder="e.g., BKS9A87X2"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'মন্তব্য (ঐচ্ছিক)' : 'Note (Optional)'}
              </label>
              <input
                type="text"
                value={purNote}
                onChange={(e) => setPurNote(e.target.value)}
                placeholder={bn ? 'প্রেরকের নম্বর বা অতিরিক্ত তথ্য' : 'Sender number or billing note'}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
            </div>

            <button
              type="submit"
              disabled={!canEdit || busy}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8] disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {bn ? 'ক্রয় রিকোয়েস্ট পাঠান' : 'Submit Purchase Request'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ==================== 10. SEND SMS REPORT ====================
  if (mode === 'msg-rep-sent') {
    const filteredLogs = smsLogs.filter((l) => {
      const matchCh = logChannelFilter === 'all' || l.channel === logChannelFilter;
      const q = logSearch.trim().toLowerCase();
      const matchQ =
        !q ||
        l.audienceLabel.toLowerCase().includes(q) ||
        l.message.toLowerCase().includes(q) ||
        l.date.includes(q);
      return matchCh && matchQ;
    });

    const totalRecipients = filteredLogs.reduce((s, l) => s + l.recipientCount, 0);
    const totalCredits = filteredLogs.reduce((s, l) => s + l.creditsUsed, 0);

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {bn ? 'প্রেরিত এসএমএস রিপোর্ট' : 'Send SMS Report'}
                </h2>
                <p className="text-xs text-slate-500">
                  {bn ? 'শিক্ষাবর্ষভিত্তিক প্রেরিত সকল এসএমএস ও ক্রেডিট খরচের হিসাব' : 'Audit log of dispatched SMS campaigns and credit usage'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  exportCsv(
                    `sent-sms-${academicYear}.csv`,
                    ['Date', 'Channel', 'Audience', 'Recipients', 'Parts', 'Credits', 'Status', 'Message'],
                    filteredLogs.map((l) => [
                      l.date,
                      l.channel,
                      l.audienceLabel,
                      l.recipientCount,
                      l.smsParts,
                      l.creditsUsed,
                      l.status,
                      l.message,
                    ])
                  )
                }
                disabled={filteredLogs.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8] hover:bg-[#dbeafe] disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
              >
                <Printer className="w-3.5 h-3.5" />
                {bn ? 'প্রিন্ট' : 'Print'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              {masterConfig.academicYears.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            <select
              value={logChannelFilter}
              onChange={(e) => setLogChannelFilter(e.target.value as 'all' | 'masking' | 'non-masking')}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="all">{bn ? 'সকল চ্যানেল' : 'All Channels'}</option>
              <option value="non-masking">Non-Masking</option>
              <option value="masking">Masking</option>
            </select>
            <div className="relative sm:col-span-2">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder={bn ? 'মেসেজ বা প্রাপক খুঁজুন...' : 'Search message or audience...'}
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 print:grid-cols-3 gap-3">
          <div className="bg-white rounded-xl border border-slate-200 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500">{bn ? 'মোট ক্যাম্পেইন' : 'Campaigns'}</div>
            <div className="text-xl font-bold text-slate-900 tabular-nums mt-1">{filteredLogs.length}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500">{bn ? 'মোট প্রাপক' : 'Recipients'}</div>
            <div className="text-xl font-bold text-[#1e40af] tabular-nums mt-1">{totalRecipients.toLocaleString('en-US')}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3.5 col-span-2 sm:col-span-1 print:col-span-1">
            <div className="text-[11px] font-semibold text-slate-500">{bn ? 'ব্যবহৃত ক্রেডিট' : 'Credits Used'}</div>
            <div className="text-xl font-bold text-emerald-700 tabular-nums mt-1">{totalCredits.toLocaleString('en-US')}</div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          {loadingLogs ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {bn ? 'লগ লোড হচ্ছে...' : 'Loading SMS logs...'}
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {bn ? 'কোনো প্রেরিত এসএমএস রেকর্ড পাওয়া যায়নি।' : 'No sent SMS logs found.'}
            </div>
          ) : (
            <>
              <div className="md:hidden print:hidden divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                {filteredLogs.map((l) => (
                  <div key={l.id} className="p-3.5 space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="tabular-nums text-[11px] font-semibold text-slate-700">{l.date}</span>
                      <span className="capitalize text-[11px] text-slate-600">{l.channel}</span>
                    </div>
                    <div className="font-semibold text-slate-900">{l.audienceLabel}</div>
                    <p className="text-slate-600 line-clamp-2">{l.message}</p>
                    <div className="flex items-center gap-3 text-[11px] tabular-nums text-slate-600">
                      <span>{bn ? 'সংখ্যা' : 'Rcpt'}: <strong className="text-slate-900">{l.recipientCount}</strong></span>
                      <span>{bn ? 'ক্রেডিট' : 'Credits'}: <strong className="text-[#1d4ed8]">{l.creditsUsed} ({l.smsParts}p)</strong></span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block print:block overflow-x-auto print:overflow-visible">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#eff6ff] text-[#1e40af] border-b border-slate-200">
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'তারিখ' : 'Date'}</th>
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'চ্যানেল' : 'Channel'}</th>
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'প্রাপক গ্রুপ' : 'Audience'}</th>
                      <th className="px-3 py-2 text-right font-bold">{bn ? 'সংখ্যা' : 'Rcpt'}</th>
                      <th className="px-3 py-2 text-right font-bold">{bn ? 'ক্রেডিট' : 'Credits'}</th>
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'বার্তা' : 'Message'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredLogs.map((l) => (
                      <tr key={l.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 tabular-nums whitespace-nowrap text-slate-700">{l.date}</td>
                        <td className="px-3 py-2 capitalize text-slate-600">{l.channel}</td>
                        <td className="px-3 py-2 font-medium text-slate-900">{l.audienceLabel}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{l.recipientCount}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-bold text-[#1d4ed8]">
                          {l.creditsUsed} ({l.smsParts}p)
                        </td>
                        <td className="px-3 py-2 text-slate-600 max-w-xs truncate" title={l.message}>
                          {l.message}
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
    );
  }

  // ==================== 11. PURCHASE SMS REPORT ====================
  const history = smsConfig.purchaseHistory || [];
  const filteredHistory = history.filter(
    (h) => purStatusFilter === 'all' || h.status === purStatusFilter
  );
  const totalQty = filteredHistory.reduce((s, h) => s + h.quantity, 0);
  const totalTk = filteredHistory.reduce((s, h) => s + h.totalAmount, 0);
  const pendingCount = history.filter((h) => h.status === 'pending').length;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
            <Receipt className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {bn ? 'এসএমএস ক্রয় রিপোর্ট' : 'Purchase SMS Report'}
            </h2>
            <p className="text-xs text-slate-500">
              {bn ? 'এসএমএস রিচার্জ ও ক্রয় রিকোয়েস্টের সম্পূর্ণ তালিকা' : 'History of SMS credit recharge requests and approvals'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <select
            value={purStatusFilter}
            onChange={(e) => setPurStatusFilter(e.target.value as 'all' | 'pending' | 'approved')}
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
          >
            <option value="all">{bn ? 'সকল স্ট্যাটাস' : 'All Status'}</option>
            <option value="pending">{bn ? 'অপেক্ষমাণ (Pending)' : 'Pending'}</option>
            <option value="approved">{bn ? 'অনুমোদিত (Approved)' : 'Approved'}</option>
          </select>
          <button
            type="button"
            onClick={() =>
              exportCsv(
                'sms-purchase-report.csv',
                ['Date', 'Channel', 'Quantity', 'Rate', 'Total', 'Method', 'TrxRef', 'Status', 'Note'],
                filteredHistory.map((h) => [
                  h.date,
                  h.channel,
                  h.quantity,
                  h.rate,
                  h.totalAmount,
                  h.paymentMethod,
                  h.trxRef,
                  h.status,
                  h.note,
                ])
              )
            }
            disabled={filteredHistory.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8] hover:bg-[#dbeafe] disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
          >
            <Printer className="w-3.5 h-3.5" />
            {bn ? 'প্রিন্ট' : 'Print'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 print:grid-cols-3 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">{bn ? 'মোট এসএমএস' : 'Total SMS'}</div>
          <div className="text-xl font-bold text-[#1e40af] tabular-nums mt-1">{totalQty.toLocaleString('en-US')}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">{bn ? 'মোট টাকা' : 'Total Amount'}</div>
          <div className="text-xl font-bold text-slate-900 tabular-nums mt-1">৳{totalTk.toLocaleString('en-US')}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5 col-span-2 sm:col-span-1 print:col-span-1">
          <div className="text-[11px] font-semibold text-slate-500">{bn ? 'অপেক্ষমাণ' : 'Pending'}</div>
          <div className="text-xl font-bold text-amber-600 tabular-nums mt-1">{pendingCount}</div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4">
        {filteredHistory.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            {bn ? 'কোনো এসএমএস ক্রয় রেকর্ড নেই।' : 'No SMS purchase records found.'}
          </div>
        ) : (
          <>
            <div className="md:hidden print:hidden divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
              {filteredHistory.map((h) => (
                <div key={h.id} className="p-3.5 space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="tabular-nums font-semibold text-slate-800">{h.date}</span>
                    <span
                      className={`inline-block px-2 py-0.5 text-[10px] font-bold uppercase rounded ${
                        h.status === 'approved'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-amber-50 text-amber-700 border border-amber-200'
                      }`}
                    >
                      {h.status}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="capitalize text-slate-700">
                      {h.channel} · <strong className="tabular-nums">{h.quantity.toLocaleString('en-US')}</strong> SMS
                    </span>
                    <span className="tabular-nums font-bold text-[#1e40af]">
                      ৳{h.totalAmount.toLocaleString('en-US')}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {h.paymentMethod} · <span className="font-mono">{h.trxRef}</span> · ৳{h.rate.toFixed(2)}/SMS
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block print:block overflow-x-auto print:overflow-visible">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#eff6ff] text-[#1e40af] border-b border-slate-200">
                    <th className="px-3 py-2 text-left font-bold">{bn ? 'তারিখ' : 'Date'}</th>
                    <th className="px-3 py-2 text-left font-bold">{bn ? 'চ্যানেল' : 'Channel'}</th>
                    <th className="px-3 py-2 text-right font-bold">{bn ? 'পরিমাণ' : 'Quantity'}</th>
                    <th className="px-3 py-2 text-right font-bold">{bn ? 'রেট' : 'Rate'}</th>
                    <th className="px-3 py-2 text-right font-bold">{bn ? 'মোট টাকা' : 'Total'}</th>
                    <th className="px-3 py-2 text-left font-bold">{bn ? 'মাধ্যম / TrxID' : 'Method / TrxID'}</th>
                    <th className="px-3 py-2 text-left font-bold">{bn ? 'স্ট্যাটাস' : 'Status'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredHistory.map((h) => (
                    <tr key={h.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 tabular-nums">{h.date}</td>
                      <td className="px-3 py-2 capitalize">{h.channel}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold">
                        {h.quantity.toLocaleString('en-US')}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">৳{h.rate.toFixed(2)}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-bold text-[#1e40af]">
                        ৳{h.totalAmount.toLocaleString('en-US')}
                      </td>
                      <td className="px-3 py-2">
                        {h.paymentMethod} · <span className="font-mono text-[11px]">{h.trxRef}</span>
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-block px-2 py-0.5 text-[10px] font-bold uppercase rounded ${
                            h.status === 'approved'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          {h.status}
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
  );
};
