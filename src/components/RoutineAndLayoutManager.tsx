import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  Check,
  Clock,
  CreditCard,
  FileCheck2,
  FileText,
  Plus,
  Printer,
  Save,
  Settings2,
  Trash2,
} from 'lucide-react';
import {
  saveLayoutConfig,
  saveRoutineConfig,
} from '../services/utilitiesService';
import type {
  AcademicMasterPayload,
  ClassRoutineSlot,
  ExamRoutineSlot,
  ExamSetupPayload,
  Institute,
  LayoutConfigPayload,
  RoutineConfigPayload,
  StaffMemberRecord,
  StudentRecord,
  SubjectsPayload,
} from '../types/portal';

interface RoutineAndLayoutManagerProps {
  mode: 'routine-manage' | 'layout-cards';
  initialRoutineTab?: 'class' | 'exam';
  initialLayoutTab?: 'id-card' | 'admit' | 'certificate' | 'settings';
  initialCertType?: 'tc' | 'testimonial';
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  subjectsConfig: SubjectsPayload;
  examSetup: ExamSetupPayload;
  staff: StaffMemberRecord[];
  students: StudentRecord[];
  routineConfig: RoutineConfigPayload;
  layoutConfig: LayoutConfigPayload;
  onRoutineUpdated: (cfg: RoutineConfigPayload) => void;
  onLayoutUpdated: (cfg: LayoutConfigPayload) => void;
  onGoEnroll: () => void;
}

const WEEK_DAYS = [
  'Saturday',
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
];

export const RoutineAndLayoutManager: React.FC<RoutineAndLayoutManagerProps> = ({
  mode,
  initialRoutineTab,
  initialLayoutTab,
  initialCertType,
  institute,
  currentUid,
  canEdit,
  masterConfig,
  subjectsConfig,
  examSetup,
  staff,
  students,
  routineConfig,
  layoutConfig,
  onRoutineUpdated,
  onLayoutUpdated,
  onGoEnroll,
}) => {
  // Common academic filters
  const [academicYear, setAcademicYear] = useState(
    masterConfig.activeYear || masterConfig.academicYears[0] || '2026'
  );
  const [department, setDepartment] = useState(masterConfig.departments[0] || '');
  const [className, setClassName] = useState(masterConfig.classes[0] || '');
  const [shift, setShift] = useState(masterConfig.shifts[0] || 'Day');
  const [section, setSection] = useState(masterConfig.sections[0] || 'A');

  // Routine states
  const [routineTab, setRoutineTab] = useState<'class' | 'exam'>(initialRoutineTab || 'class');
  const [dayOfWeek, setDayOfWeek] = useState('Saturday');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('09:45');
  const [subjectId, setSubjectId] = useState(subjectsConfig.items[0]?.id || '');
  const [teacherName, setTeacherName] = useState(
    staff.find((s) => s.status === 'active')?.name || ''
  );
  const [roomNo, setRoomNo] = useState('101');

  const [selectedExamId, setSelectedExamId] = useState(examSetup.exams[0]?.id || '');
  const [examDate, setExamDate] = useState(
    examSetup.exams[0]?.startDate || new Date().toISOString().slice(0, 10)
  );
  const [examStartTime, setExamStartTime] = useState('10:00');
  const [examEndTime, setExamEndTime] = useState('13:00');
  const [examSubjectId, setExamSubjectId] = useState(subjectsConfig.items[0]?.id || '');
  const [examRoomNo, setExamRoomNo] = useState('Hall-1');
  const [invigilatorName, setInvigilatorName] = useState(
    staff.find((s) => s.status === 'active')?.name || ''
  );

  // Layout & Certificate states
  const [layoutTab, setLayoutTab] = useState<'id-card' | 'admit' | 'certificate' | 'settings'>(
    initialLayoutTab || 'id-card'
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);

  // Certificate fields
  const [certType, setCertType] = useState<'tc' | 'testimonial'>(initialCertType || 'tc');

  useEffect(() => {
    if (initialRoutineTab) setRoutineTab(initialRoutineTab);
  }, [initialRoutineTab]);

  useEffect(() => {
    if (initialLayoutTab) setLayoutTab(initialLayoutTab);
  }, [initialLayoutTab]);

  useEffect(() => {
    if (initialCertType) setCertType(initialCertType);
  }, [initialCertType]);
  const [certStudentId, setCertStudentId] = useState(students[0]?.id || '');
  const [certIssueDate, setCertIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [certSerialNo, setCertSerialNo] = useState(
    `${institute.code}/${new Date().getFullYear()}/001`
  );
  const [certPassedNote, setCertPassedNote] = useState(
    `Promoted / Completed Academic Year ${masterConfig.activeYear || '2026'}`
  );
  const [certGpaNote, setCertGpaNote] = useState('Good academic standing');
  const [certConduct, setCertConduct] = useState('Excellent');
  const [certReason, setCertReason] = useState('Guardian transfer / Higher study');

  // Print layout config draft
  const [layoutDraft, setLayoutDraft] = useState<LayoutConfigPayload>(layoutConfig);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const activeStaff = useMemo(() => staff.filter((s) => s.status === 'active'), [staff]);

  const deptSubjects = useMemo(() => {
    const filtered = subjectsConfig.items.filter(
      (s) => s.active && (!department || s.department === department)
    );
    return filtered.length ? filtered : subjectsConfig.items.filter((s) => s.active);
  }, [subjectsConfig.items, department]);

  const filteredClassSlots = useMemo(() => {
    return routineConfig.classSlots
      .filter(
        (s) =>
          s.academicYear === academicYear &&
          s.department === department &&
          s.className === className &&
          s.shift === shift &&
          s.section === section
      )
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [routineConfig.classSlots, academicYear, department, className, shift, section]);

  const selectedExam = useMemo(
    () => examSetup.exams.find((e) => e.id === selectedExamId) || examSetup.exams[0] || null,
    [examSetup.exams, selectedExamId]
  );

  const filteredExamSlots = useMemo(() => {
    return routineConfig.examSlots
      .filter(
        (s) =>
          (!selectedExamId || s.examId === selectedExamId) &&
          (!department || s.department === department) &&
          (!className || s.className === className)
      )
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
  }, [routineConfig.examSlots, selectedExamId, department, className]);

  const filteredStudents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return students.filter((s) => {
      if (s.status !== 'active') return false;
      if (academicYear && s.academicYear !== academicYear) return false;
      if (department && s.department !== department) return false;
      if (className && s.className !== className) return false;
      if (shift && s.shift !== shift) return false;
      if (section && s.section !== section) return false;
      if (
        q &&
        !s.name.toLowerCase().includes(q) &&
        !s.studentCode.toLowerCase().includes(q) &&
        !s.roll.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [students, academicYear, department, className, shift, section, searchTerm]);

  const printableStudents = useMemo(() => {
    if (selectedStudentIds.length > 0) {
      const set = new Set(selectedStudentIds);
      return filteredStudents.filter((s) => set.has(s.id));
    }
    return filteredStudents.slice(0, 16);
  }, [filteredStudents, selectedStudentIds]);

  const certStudent = useMemo(
    () => students.find((s) => s.id === certStudentId) || filteredStudents[0] || students[0] || null,
    [students, filteredStudents, certStudentId]
  );

  const handleAddClassSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const sub =
      subjectsConfig.items.find((s) => s.id === subjectId) || deptSubjects[0] || null;
    if (!sub) {
      setFeedback({ type: 'err', text: 'Configure subjects in Master Settings first.' });
      return;
    }

    const newSlot: ClassRoutineSlot = {
      id: `cr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      academicYear,
      department,
      className,
      shift,
      section,
      dayOfWeek,
      startTime,
      endTime,
      subjectName: sub.name,
      subjectCode: sub.code,
      teacherName: teacherName.trim() || 'TBA',
      roomNo: roomNo.trim() || 'Room-1',
    };

    const nextCfg: RoutineConfigPayload = {
      ...routineConfig,
      classSlots: [...routineConfig.classSlots, newSlot],
    };

    setSaving(true);
    setFeedback(null);
    try {
      await saveRoutineConfig(institute.id, currentUid, nextCfg);
      onRoutineUpdated(nextCfg);
      setFeedback({ type: 'ok', text: `Added ${dayOfWeek} (${startTime}–${endTime}) slot.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save class routine slot.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClassSlot = async (slotId: string) => {
    if (!canEdit) return;
    const nextCfg: RoutineConfigPayload = {
      ...routineConfig,
      classSlots: routineConfig.classSlots.filter((s) => s.id !== slotId),
    };
    setSaving(true);
    setFeedback(null);
    try {
      await saveRoutineConfig(institute.id, currentUid, nextCfg);
      onRoutineUpdated(nextCfg);
      setFeedback({ type: 'ok', text: 'Class routine slot removed.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to remove routine slot.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAddExamSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!selectedExam) {
      setFeedback({ type: 'err', text: 'Create an exam in Exam Setup first.' });
      return;
    }
    const sub =
      subjectsConfig.items.find((s) => s.id === examSubjectId) || deptSubjects[0] || null;
    if (!sub) {
      setFeedback({ type: 'err', text: 'No active subject selected.' });
      return;
    }

    const newSlot: ExamRoutineSlot = {
      id: `er_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      examId: selectedExam.id,
      examTitle: selectedExam.title,
      academicYear,
      department,
      className,
      date: examDate,
      startTime: examStartTime,
      endTime: examEndTime,
      subjectName: sub.name,
      subjectCode: sub.code,
      roomNo: examRoomNo.trim() || 'Hall-1',
      invigilatorName: invigilatorName.trim() || 'Duty Teacher',
    };

    const nextCfg: RoutineConfigPayload = {
      ...routineConfig,
      examSlots: [...routineConfig.examSlots, newSlot],
    };

    setSaving(true);
    setFeedback(null);
    try {
      await saveRoutineConfig(institute.id, currentUid, nextCfg);
      onRoutineUpdated(nextCfg);
      setFeedback({ type: 'ok', text: `Scheduled ${sub.name} on ${examDate}.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save exam schedule slot.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExamSlot = async (slotId: string) => {
    if (!canEdit) return;
    const nextCfg: RoutineConfigPayload = {
      ...routineConfig,
      examSlots: routineConfig.examSlots.filter((s) => s.id !== slotId),
    };
    setSaving(true);
    setFeedback(null);
    try {
      await saveRoutineConfig(institute.id, currentUid, nextCfg);
      onRoutineUpdated(nextCfg);
      setFeedback({ type: 'ok', text: 'Exam schedule entry deleted.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete exam slot.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveLayoutSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    setFeedback(null);
    try {
      await saveLayoutConfig(institute.id, currentUid, layoutDraft);
      onLayoutUpdated(layoutDraft);
      setFeedback({ type: 'ok', text: 'Certificate & card layout settings saved.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update layout settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const toggleStudentSelection = (id: string) => {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectAllFiltered = () => {
    if (selectedStudentIds.length === filteredStudents.length && filteredStudents.length > 0) {
      setSelectedStudentIds([]);
    } else {
      setSelectedStudentIds(filteredStudents.map((s) => s.id));
    }
  };

  // ==================== MODE 1: ROUTINE MANAGEMENT ====================
  if (mode === 'routine-manage') {
    return (
      <div className="space-y-6">
        {/* Header & Sub-tabs */}
        <div className="print:hidden bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-bold text-slate-900">Class &amp; Exam Routine Management</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Build weekly class timetables with teacher assignment and exam seat schedules
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setRoutineTab('class');
                setFeedback(null);
              }}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                routineTab === 'class'
                  ? 'bg-[#2563eb] text-white border-[#2563eb]'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              Weekly Class Routine
            </button>
            <button
              type="button"
              onClick={() => {
                setRoutineTab('exam');
                setFeedback(null);
              }}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                routineTab === 'exam'
                  ? 'bg-[#2563eb] text-white border-[#2563eb]'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              Exam Date Sheet
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Schedule</span>
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`ip-anim-toast print:hidden p-3.5 rounded-xl border text-xs ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Academic Filters */}
        <div className="print:hidden bg-white border border-slate-200 rounded-xl p-4 sm:p-5 grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Academic Year</label>
            <select
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {masterConfig.academicYears.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Department</label>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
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
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Class</label>
            <select
              value={className}
              onChange={(e) => setClassName(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {masterConfig.classes.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          {routineTab === 'class' ? (
            <>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Shift</label>
                <select
                  value={shift}
                  onChange={(e) => setShift(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {masterConfig.shifts.map((sh) => (
                    <option key={sh} value={sh}>
                      {sh}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Section</label>
                <select
                  value={section}
                  onChange={(e) => setSection(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {masterConfig.sections.map((sec) => (
                    <option key={sec} value={sec}>
                      {sec}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : (
            <div className="col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Select Exam</label>
              <select
                value={selectedExamId}
                onChange={(e) => setSelectedExamId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {examSetup.exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.title} ({ex.academicYear})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {routineTab === 'class' ? (
          <>
            {canEdit && (
              <form
                onSubmit={handleAddClassSlot}
                className="print:hidden bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  <Clock className="w-4 h-4 text-[#2563eb]" />
                  <span>
                    Add Period Slot — {department} · {className} ({shift} / Sec {section})
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Day</label>
                    <select
                      value={dayOfWeek}
                      onChange={(e) => setDayOfWeek(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {WEEK_DAYS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Start</label>
                    <input
                      type="time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      required
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">End</label>
                    <input
                      type="time"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      required
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Subject</label>
                    <select
                      value={subjectId}
                      onChange={(e) => setSubjectId(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {deptSubjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.code} - {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Teacher</label>
                    <input
                      list="hr-teacher-suggestions"
                      value={teacherName}
                      onChange={(e) => setTeacherName(e.target.value)}
                      placeholder="Select or type teacher"
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <datalist id="hr-teacher-suggestions">
                      {activeStaff.map((st) => (
                        <option key={st.id} value={st.name} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Room</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={roomNo}
                        onChange={(e) => setRoomNo(e.target.value)}
                        placeholder="101"
                        className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg shrink-0 disabled:opacity-60"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>
                </div>
              </form>
            )}

            {/* Printable Class Timetable */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 print:p-6 space-y-5">
              <div className="border-b border-slate-200 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">{institute.name}</h2>
                  <p className="text-xs text-slate-500">{institute.address}</p>
                </div>
                <div className="text-xs text-slate-700 sm:text-right">
                  <div className="font-bold text-slate-900">
                    Weekly Class Routine — {academicYear}
                  </div>
                  <div>
                    {department} · {className} · Shift: {shift} · Section: {section}
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                {WEEK_DAYS.map((day) => {
                  const daySlots = filteredClassSlots.filter((s) => s.dayOfWeek === day);
                  return (
                    <div
                      key={day}
                      className="border border-slate-200 rounded-lg overflow-hidden break-inside-avoid"
                    >
                      <div className="bg-slate-50 px-4 py-2 border-b border-slate-200 flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800">{day}</span>
                        <span className="text-[11px] font-mono-num text-slate-500">
                          {daySlots.length} period{daySlots.length === 1 ? '' : 's'}
                        </span>
                      </div>
                      {daySlots.length === 0 ? (
                        <div className="px-4 py-3 text-xs text-slate-400">
                          No class periods assigned for {day}.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3">
                          {daySlots.map((slot) => (
                            <div
                              key={slot.id}
                              className="p-3 rounded-lg border border-slate-200 bg-white flex flex-col justify-between gap-2"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="text-[11px] font-mono-num font-semibold text-[#2563eb]">
                                    {slot.startTime} – {slot.endTime}
                                  </div>
                                  <div className="text-xs font-bold text-slate-900 mt-0.5">
                                    {slot.subjectName}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    Code: <span className="font-mono-num">{slot.subjectCode}</span> ·
                                    Room {slot.roomNo}
                                  </div>
                                </div>
                                {canEdit && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteClassSlot(slot.id)}
                                    className="print:hidden p-1 text-slate-400 hover:text-rose-600"
                                    title="Remove slot"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-600 pt-1.5 border-t border-slate-100">
                                Teacher: <strong className="text-slate-800">{slot.teacherName}</strong>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        ) : (
          <>
            {canEdit && (
              <form
                onSubmit={handleAddExamSlot}
                className="print:hidden bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                  <Calendar className="w-4 h-4 text-[#2563eb]" />
                  <span>
                    Add Exam Schedule Row — {selectedExam?.title || 'Select Exam'} ({department} ·{' '}
                    {className})
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Exam Date</label>
                    <input
                      type="date"
                      value={examDate}
                      onChange={(e) => setExamDate(e.target.value)}
                      required
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Start</label>
                    <input
                      type="time"
                      value={examStartTime}
                      onChange={(e) => setExamStartTime(e.target.value)}
                      required
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">End</label>
                    <input
                      type="time"
                      value={examEndTime}
                      onChange={(e) => setExamEndTime(e.target.value)}
                      required
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Subject</label>
                    <select
                      value={examSubjectId}
                      onChange={(e) => setExamSubjectId(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {deptSubjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.code} - {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Room / Hall</label>
                    <input
                      type="text"
                      value={examRoomNo}
                      onChange={(e) => setExamRoomNo(e.target.value)}
                      placeholder="Hall-1"
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Invigilator</label>
                    <div className="flex gap-2">
                      <input
                        list="hr-invigilator-suggestions"
                        value={invigilatorName}
                        onChange={(e) => setInvigilatorName(e.target.value)}
                        placeholder="Staff name"
                        className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                      />
                      <datalist id="hr-invigilator-suggestions">
                        {activeStaff.map((st) => (
                          <option key={st.id} value={st.name} />
                        ))}
                      </datalist>
                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg shrink-0 disabled:opacity-60"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>
                </div>
              </form>
            )}

            {/* Printable Exam Date Sheet */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 print:p-6 space-y-4">
              <div className="border-b border-slate-200 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">{institute.name}</h2>
                  <p className="text-xs text-slate-500">{institute.address}</p>
                </div>
                <div className="text-xs text-slate-700 sm:text-right">
                  <div className="font-bold text-slate-900">
                    {selectedExam?.title || 'Examination Schedule'}
                  </div>
                  <div>
                    Year {academicYear} · {department} · {className}
                  </div>
                </div>
              </div>

              {filteredExamSlots.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  No exam dates added for {department} · {className} yet.
                </div>
              ) : (
                <>
                  <div className="md:hidden print:hidden divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                    {filteredExamSlots.map((slot) => (
                      <div key={slot.id} className="p-3.5 flex items-start justify-between gap-2 text-xs">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono-num font-bold text-slate-900">{slot.date}</span>
                            <span className="font-mono-num text-[11px] text-[#2563eb] font-semibold">
                              {slot.startTime} – {slot.endTime}
                            </span>
                          </div>
                          <div className="font-semibold text-slate-900">
                            <span className="font-mono-num text-slate-500">{slot.subjectCode}</span> · {slot.subjectName}
                          </div>
                          <div className="text-[11px] text-slate-600">
                            {slot.roomNo} · {slot.invigilatorName}
                          </div>
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteExamSlot(slot.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 shrink-0"
                            aria-label="Delete exam slot"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="hidden md:block print:block overflow-x-auto print:overflow-visible">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                          <th className="py-2.5 px-3 font-semibold">Date</th>
                          <th className="py-2.5 px-3 font-semibold">Time</th>
                          <th className="py-2.5 px-3 font-semibold">Code</th>
                          <th className="py-2.5 px-3 font-semibold">Subject</th>
                          <th className="py-2.5 px-3 font-semibold">Room / Hall</th>
                          <th className="py-2.5 px-3 font-semibold">Invigilator</th>
                          {canEdit && <th className="print:hidden py-2.5 px-3 text-right font-semibold">Action</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {filteredExamSlots.map((slot) => (
                          <tr key={slot.id} className="border-b border-slate-100">
                            <td className="py-2.5 px-3 font-mono-num font-semibold text-slate-900">
                              {slot.date}
                            </td>
                            <td className="py-2.5 px-3 font-mono-num text-slate-700">
                              {slot.startTime} – {slot.endTime}
                            </td>
                            <td className="py-2.5 px-3 font-mono-num text-slate-600">
                              {slot.subjectCode}
                            </td>
                            <td className="py-2.5 px-3 font-medium text-slate-900">
                              {slot.subjectName}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700">{slot.roomNo}</td>
                            <td className="py-2.5 px-3 text-slate-700">{slot.invigilatorName}</td>
                            {canEdit && (
                              <td className="print:hidden py-2.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteExamSlot(slot.id)}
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
          </>
        )}
      </div>
    );
  }

  // ==================== MODE 2: LAYOUT & CERTIFICATES ====================
  return (
    <div className="space-y-6">
      {/* Header & Tabs */}
      <div className="print:hidden bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-slate-900">ID Card, Admit Card &amp; Certificates</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Print student identity cards, examination admit cards, Transfer Certificates (TC) and testimonials
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setLayoutTab('id-card');
              setFeedback(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border ${
              layoutTab === 'id-card'
                ? 'bg-[#2563eb] text-white border-[#2563eb]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5" />
            <span>ID Cards</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setLayoutTab('admit');
              setFeedback(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border ${
              layoutTab === 'admit'
                ? 'bg-[#2563eb] text-white border-[#2563eb]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>Admit Cards</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setLayoutTab('certificate');
              setFeedback(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border ${
              layoutTab === 'certificate'
                ? 'bg-[#2563eb] text-white border-[#2563eb]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Award className="w-3.5 h-3.5" />
            <span>TC &amp; Testimonial</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setLayoutTab('settings');
              setLayoutDraft(layoutConfig);
              setFeedback(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border ${
              layoutTab === 'settings'
                ? 'bg-[#2563eb] text-white border-[#2563eb]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>Print Settings</span>
          </button>
          {layoutTab !== 'settings' && (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`ip-anim-toast print:hidden p-3.5 rounded-xl border text-xs ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {students.length === 0 && layoutTab !== 'settings' ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
          <FileText className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-sm font-bold text-slate-900">No Enrolled Students Yet</div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Enroll students first to generate printable ID cards, Exam Admit cards, Transfer Certificates, and Testimonials.
          </p>
          <button
            type="button"
            onClick={onGoEnroll}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
          >
            Go to Student Enrollment
          </button>
        </div>
      ) : layoutTab === 'settings' ? (
        <form
          onSubmit={handleSaveLayoutSettings}
          className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 max-w-2xl space-y-4"
        >
          <h2 className="text-sm font-bold text-slate-900">Card &amp; Certificate Template Settings</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Institute Motto</label>
              <input
                type="text"
                value={layoutDraft.motto}
                onChange={(e) => setLayoutDraft({ ...layoutDraft, motto: e.target.value })}
                disabled={!canEdit}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">ID Card Validity Label</label>
              <input
                type="text"
                value={layoutDraft.validYearText}
                onChange={(e) => setLayoutDraft({ ...layoutDraft, validYearText: e.target.value })}
                disabled={!canEdit}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Head / Principal Signature Title</label>
              <input
                type="text"
                value={layoutDraft.principalTitle}
                onChange={(e) => setLayoutDraft({ ...layoutDraft, principalTitle: e.target.value })}
                disabled={!canEdit}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Exam Controller Title</label>
              <input
                type="text"
                value={layoutDraft.controllerTitle}
                onChange={(e) => setLayoutDraft({ ...layoutDraft, controllerTitle: e.target.value })}
                disabled={!canEdit}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Certificate Salutation / Sub-header</label>
              <input
                type="text"
                value={layoutDraft.tcHeaderNote}
                onChange={(e) => setLayoutDraft({ ...layoutDraft, tcHeaderNote: e.target.value })}
                disabled={!canEdit}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          {canEdit && (
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Print Settings'}</span>
            </button>
          )}
        </form>
      ) : (layoutTab === 'id-card' || layoutTab === 'admit') ? (
        <>
          {/* Filter + Selection Controls */}
          <div className="print:hidden bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Year</label>
                <select
                  value={academicYear}
                  onChange={(e) => {
                    setAcademicYear(e.target.value);
                    setSelectedStudentIds([]);
                  }}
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
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Department</label>
                <select
                  value={department}
                  onChange={(e) => {
                    setDepartment(e.target.value);
                    setSelectedStudentIds([]);
                  }}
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
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Class</label>
                <select
                  value={className}
                  onChange={(e) => {
                    setClassName(e.target.value);
                    setSelectedStudentIds([]);
                  }}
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
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Shift</label>
                <select
                  value={shift}
                  onChange={(e) => setShift(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {masterConfig.shifts.map((sh) => (
                    <option key={sh} value={sh}>
                      {sh}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Section</label>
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
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Search</label>
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Name / Roll / ID"
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            {layoutTab === 'admit' && (
              <div className="max-w-md">
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Examination Term (Pulls Exam Schedule Automatically)
                </label>
                <select
                  value={selectedExamId}
                  onChange={(e) => setSelectedExamId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {examSetup.exams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.title} ({ex.startDate} to {ex.endDate})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
              <div className="text-slate-600">
                Matched <strong className="font-mono-num text-slate-900">{filteredStudents.length}</strong> students
                {selectedStudentIds.length > 0
                  ? ` · ${selectedStudentIds.length} selected for printing`
                  : ' · Showing up to 16 cards (check specific students to print custom batch)'}
              </div>
              {filteredStudents.length > 0 && (
                <button
                  type="button"
                  onClick={selectAllFiltered}
                  className="text-xs font-semibold text-[#2563eb] hover:underline"
                >
                  {selectedStudentIds.length === filteredStudents.length ? 'Clear Selection' : 'Select All Matched'}
                </button>
              )}
            </div>

            {filteredStudents.length > 0 && (
              <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto pt-1">
                {filteredStudents.map((st) => {
                  const checked = selectedStudentIds.includes(st.id);
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => toggleStudentSelection(st.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] rounded-md border transition-colors ${
                        checked
                          ? 'bg-blue-50 border-[#2563eb] text-blue-900 font-semibold'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3 text-[#2563eb]" />}
                      <span className="font-mono-num">R:{st.roll}</span>
                      <span>{st.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {printableStudents.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              No active students found matching the selected class filters.
            </div>
          ) : layoutTab === 'id-card' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 print:grid-cols-2">
              {printableStudents.map((stu) => (
                <div
                  key={stu.id}
                  className="bg-white border border-slate-300 rounded-xl overflow-hidden break-inside-avoid shadow-none"
                >
                  <div className="bg-[#0f2942] text-white px-4 py-3 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-[#2563eb] text-white font-bold text-xs flex items-center justify-center shrink-0">
                      {institute.logoInitials}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold truncate">{institute.name}</div>
                      <div className="text-[10px] text-slate-300 truncate">{layoutConfig.motto}</div>
                    </div>
                  </div>
                  <div className="p-4 space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                      <span className="text-[11px] font-bold tracking-wider uppercase text-[#2563eb]">
                        Student Identity Card
                      </span>
                      <span className="text-[11px] font-mono-num font-bold text-slate-800">
                        {stu.studentCode}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-y-1.5 gap-x-3 text-xs">
                      <div className="col-span-2">
                        <span className="text-slate-500 text-[11px]">Student Name: </span>
                        <strong className="text-slate-900">{stu.name}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500 text-[11px]">Roll No: </span>
                        <strong className="font-mono-num text-slate-900">{stu.roll}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500 text-[11px]">Year: </span>
                        <strong className="font-mono-num text-slate-900">{stu.academicYear}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500 text-[11px]">Department: </span>
                        <span className="text-slate-800 font-medium">{stu.department}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 text-[11px]">Class: </span>
                        <span className="text-slate-800 font-medium">{stu.className}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 text-[11px]">Shift / Sec: </span>
                        <span className="text-slate-800">
                          {stu.shift} · {stu.section}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 text-[11px]">Guardian Tel: </span>
                        <span className="font-mono-num text-slate-800">{stu.guardianPhone}</span>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-200 flex flex-wrap items-end justify-between gap-2 text-[10px] text-slate-500">
                      <span>{layoutConfig.validYearText}</span>
                      <div className="text-center">
                        <div className="w-28 border-b border-slate-400 mb-0.5" />
                        <span className="font-semibold text-slate-700">{layoutConfig.principalTitle}</span>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-5">
              {printableStudents.map((stu) => (
                <div
                  key={stu.id}
                  className="bg-white border border-slate-300 rounded-xl p-4 sm:p-5 print:p-5 space-y-4 break-inside-avoid"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-200 pb-3 gap-2">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-[#2563eb] text-white font-bold text-xs flex items-center justify-center shrink-0">
                        {institute.logoInitials}
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">{institute.name}</h3>
                        <p className="text-[11px] text-slate-500">{institute.address}</p>
                      </div>
                    </div>
                    <div className="sm:text-right">
                      <div className="text-xs font-bold uppercase tracking-wide text-[#2563eb]">
                        Examination Admit Card
                      </div>
                      <div className="text-xs font-semibold text-slate-800">
                        {selectedExam?.title || 'Term Examination'}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3">
                    <div>
                      <span className="text-slate-500 text-[11px]">Name: </span>
                      <strong className="text-slate-900">{stu.name}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 text-[11px]">Student ID: </span>
                      <strong className="font-mono-num text-slate-900">{stu.studentCode}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 text-[11px]">Roll No: </span>
                      <strong className="font-mono-num text-slate-900">{stu.roll}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 text-[11px]">Group: </span>
                      <span className="text-slate-800">{stu.group}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 text-[11px]">Department: </span>
                      <span className="text-slate-800">{stu.department}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 text-[11px]">Class: </span>
                      <span className="text-slate-800">{stu.className}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 text-[11px]">Shift / Section: </span>
                      <span className="text-slate-800">
                        {stu.shift} · {stu.section}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 text-[11px]">Guardian: </span>
                      <span className="text-slate-800">{stu.guardianName}</span>
                    </div>
                  </div>

                  {filteredExamSlots.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-[11px] text-left border-collapse border border-slate-200">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                            <th className="py-1.5 px-2.5 font-semibold">Date</th>
                            <th className="py-1.5 px-2.5 font-semibold">Time</th>
                            <th className="py-1.5 px-2.5 font-semibold">Subject</th>
                            <th className="py-1.5 px-2.5 font-semibold">Room</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredExamSlots.map((slot) => (
                            <tr key={slot.id} className="border-b border-slate-100">
                              <td className="py-1.5 px-2.5 font-mono-num">{slot.date}</td>
                              <td className="py-1.5 px-2.5 font-mono-num">
                                {slot.startTime}–{slot.endTime}
                              </td>
                              <td className="py-1.5 px-2.5">
                                {slot.subjectCode} · {slot.subjectName}
                              </td>
                              <td className="py-1.5 px-2.5">{slot.roomNo}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="pt-4 flex flex-col sm:flex-row print:flex-row items-center sm:items-end print:items-end justify-between gap-4 sm:gap-2 print:gap-2 text-[11px] text-slate-600">
                    <div className="text-center">
                      <div className="w-36 border-b border-slate-400 mb-1" />
                      <span>{layoutConfig.controllerTitle}</span>
                    </div>
                    <div className="text-center">
                      <div className="w-36 border-b border-slate-400 mb-1" />
                      <span>{layoutConfig.principalTitle}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        /* TC & TESTIMONIAL BUILDER */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="print:hidden lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3 h-fit">
            <h2 className="text-sm font-bold text-slate-900">Certificate Details</h2>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Certificate Type
              </label>
              <select
                value={certType}
                onChange={(e) => setCertType(e.target.value as 'tc' | 'testimonial')}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="tc">Transfer Certificate (TC)</option>
                <option value="testimonial">Character &amp; Academic Testimonial</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Select Student
              </label>
              <select
                value={certStudent?.id || ''}
                onChange={(e) => setCertStudentId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.studentCode} · {st.name} ({st.className})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Issue Date</label>
                <input
                  type="date"
                  value={certIssueDate}
                  onChange={(e) => setCertIssueDate(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Ref / Serial</label>
                <input
                  type="text"
                  value={certSerialNo}
                  onChange={(e) => setCertSerialNo(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Last Exam / Class Status
              </label>
              <input
                type="text"
                value={certPassedNote}
                onChange={(e) => setCertPassedNote(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Result / GPA Remark
              </label>
              <input
                type="text"
                value={certGpaNote}
                onChange={(e) => setCertGpaNote(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Moral Character &amp; Conduct
              </label>
              <select
                value={certConduct}
                onChange={(e) => setCertConduct(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="Excellent">Excellent</option>
                <option value="Very Good">Very Good</option>
                <option value="Good">Good</option>
                <option value="Satisfactory">Satisfactory</option>
              </select>
            </div>
            {certType === 'tc' && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Reason for Leaving
                </label>
                <input
                  type="text"
                  value={certReason}
                  onChange={(e) => setCertReason(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            )}
          </div>

          <div className="lg:col-span-8">
            {certStudent && (
              <div className="bg-white border-2 border-slate-300 rounded-xl p-4 sm:p-8 print:p-8 space-y-5 sm:space-y-6 print:border-slate-500">
                <div className="text-center border-b-2 border-slate-200 pb-4 space-y-1">
                  <div className="w-11 h-11 rounded-xl bg-[#2563eb] text-white font-bold text-sm flex items-center justify-center mx-auto mb-2">
                    {institute.logoInitials}
                  </div>
                  <h2 className="text-lg sm:text-xl font-bold text-slate-900">{institute.name}</h2>
                  <p className="text-xs text-slate-600">
                    {institute.address} · Code: <span className="font-mono-num">{institute.code}</span>
                  </p>
                  <p className="text-xs italic text-slate-500">{layoutConfig.motto}</p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 font-mono-num">
                  <span>Ref No: {certSerialNo}</span>
                  <span>Issue Date: {certIssueDate}</span>
                </div>

                <div className="text-center">
                  <div className="inline-block px-4 sm:px-5 py-1.5 border border-slate-800 rounded text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-900">
                    {certType === 'tc' ? 'Transfer Certificate' : 'Academic & Character Testimonial'}
                  </div>
                  <div className="text-xs text-slate-500 mt-2">{layoutConfig.tcHeaderNote}</div>
                </div>

                <div className="text-xs sm:text-sm print:text-sm text-slate-800 leading-6 sm:leading-7 print:leading-7 space-y-4">
                  <p>
                    This is to certify that <strong>{certStudent.name}</strong>, Student ID{' '}
                    <strong className="font-mono-num">{certStudent.studentCode}</strong>, ward of{' '}
                    <strong>{certStudent.guardianName}</strong>, was a bonafide student of this
                    institute in <strong>{certStudent.department}</strong> department, Class{' '}
                    <strong>{certStudent.className}</strong> (Shift: {certStudent.shift}, Section:{' '}
                    {certStudent.section}, Roll No:{' '}
                    <span className="font-mono-num font-semibold">{certStudent.roll}</span>) during
                    academic year <span className="font-mono-num">{certStudent.academicYear}</span>.
                  </p>
                  <p>
                    According to the admission register, their date of birth is{' '}
                    <strong className="font-mono-num">{certStudent.dateOfBirth}</strong> and
                    admission date was{' '}
                    <strong className="font-mono-num">{certStudent.admissionDate}</strong>. Their
                    academic record shows: <strong>{certPassedNote}</strong> ({certGpaNote}).
                  </p>
                  <p>
                    To the best of our knowledge, their moral character and conduct during their stay
                    at this institute was <strong>{certConduct}</strong>.{' '}
                    {certType === 'tc'
                      ? `All institute dues have been cleared and this Transfer Certificate is issued upon application (${certReason}).`
                      : 'We wish them every success in their future academic and professional endeavors.'}
                  </p>
                </div>

                <div className="pt-8 sm:pt-12 print:pt-12 flex flex-col sm:flex-row print:flex-row items-center sm:items-end print:items-end justify-between gap-6 sm:gap-2 print:gap-2 text-xs text-slate-700">
                  <div className="text-center">
                    <div className="w-40 border-b border-slate-400 mb-1" />
                    <span>Office / Prepared By</span>
                  </div>
                  <div className="text-center">
                    <div className="w-44 border-b border-slate-400 mb-1" />
                    <span className="font-semibold">{layoutConfig.principalTitle}</span>
                    <div className="text-[11px] text-slate-500">{institute.name}</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
