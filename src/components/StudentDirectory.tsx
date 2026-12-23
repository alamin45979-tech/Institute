import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  CheckCircle2,
  Download,
  Edit3,
  Printer,
  Search,
  Users,
  X,
} from 'lucide-react';
import {
  isValidSixDigitStudentCode,
  promoteStudentsBatch,
  updateOrMoveStudent,
} from '../services/studentService';
import { useLanguage } from '../lib/i18n';
import {
  hasDigitsInName,
  isValidPhone11,
  sanitizeDigitsOnly,
  sanitizeNameOnly,
  sanitizePhoneInput,
  transliterateEnToBn,
} from '../lib/inputValidation';
import type {
  AcademicMasterPayload,
  Institute,
  InstituteStats,
  StudentCategory,
  StudentGender,
  StudentRecord,
  StudentReligion,
} from '../types/portal';

interface StudentDirectoryProps {
  mode: 'stu-directory' | 'stu-promotion';
  institute: Institute;
  currentUid: string;
  canEdit?: boolean;
  masterConfig: AcademicMasterPayload;
  students: StudentRecord[];
  onStudentsUpdated: (allStudents: StudentRecord[], nextStats: InstituteStats) => void;
  onGoEnroll: () => void;
}

export const StudentDirectory: React.FC<StudentDirectoryProps> = ({
  mode,
  institute,
  currentUid,
  canEdit = true,
  masterConfig,
  students,
  onStudentsUpdated,
  onGoEnroll,
}) => {
  const { tx } = useLanguage();
  const [subTab, setSubTab] = useState<'list' | 'summary'>('list');
  const [search, setSearch] = useState('');
  const [yearFilter, setYearFilter] = useState<string>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [sectionFilter, setSectionFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'inactive'>('ALL');

  const [editTarget, setEditTarget] = useState<StudentRecord | null>(null);
  const [editForm, setEditForm] = useState<StudentRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Promotion State
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [targetYear, setTargetYear] = useState(masterConfig.academicYears[0] || '2026');
  const [targetSession, setTargetSession] = useState(masterConfig.sessions[0] || 'N/A');
  const [targetDept, setTargetDept] = useState(masterConfig.departments[0] || 'School');
  const [targetClass, setTargetClass] = useState(masterConfig.classes[1] || masterConfig.classes[0] || 'Seven');
  const [targetShift, setTargetShift] = useState(masterConfig.shifts[0] || 'Day');
  const [targetSection, setTargetSection] = useState(masterConfig.sections[0] || 'A');
  const [targetGroup, setTargetGroup] = useState(masterConfig.groups[0] || 'Common');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students
      .filter((s) => {
        if (yearFilter !== 'ALL' && s.academicYear !== yearFilter) return false;
        if (deptFilter !== 'ALL' && s.department !== deptFilter) return false;
        if (classFilter !== 'ALL' && s.className !== classFilter) return false;
        if (sectionFilter !== 'ALL' && s.section !== sectionFilter) return false;
        if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.studentCode.toLowerCase().includes(q) ||
          s.roll.toLowerCase().includes(q) ||
          s.guardianPhone.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => Number(a.roll || 0) - Number(b.roll || 0));
  }, [students, search, yearFilter, deptFilter, classFilter, sectionFilter, statusFilter]);

  const summaryRows = useMemo(() => {
    const groups = new Map<
      string,
      {
        department: string;
        className: string;
        total: number;
        active: number;
        male: number;
        female: number;
        islam: number;
        hinduism: number;
        otherReligion: number;
      }
    >();

    for (const s of filtered) {
      const key = `${s.department}__${s.className}`;
      if (!groups.has(key)) {
        groups.set(key, {
          department: s.department,
          className: s.className,
          total: 0,
          active: 0,
          male: 0,
          female: 0,
          islam: 0,
          hinduism: 0,
          otherReligion: 0,
        });
      }
      const g = groups.get(key)!;
      g.total += 1;
      if (s.status === 'active') g.active += 1;
      if (s.gender === 'Male') g.male += 1;
      else if (s.gender === 'Female') g.female += 1;
      if (s.religion === 'Islam') g.islam += 1;
      else if (s.religion === 'Hinduism') g.hinduism += 1;
      else g.otherReligion += 1;
    }

    return Array.from(groups.values());
  }, [filtered]);

  const handleExportCsv = () => {
    const header =
      'StudentID,Roll,Name,FatherName,MotherName,DateOfBirth,Gender,Religion,Mobile,Address,Year,Department,Class,Shift,Section,Group,Status\n';
    const body = filtered
      .map(
        (s) =>
          `"${s.studentCode}","${s.roll}","${s.name}","${s.fatherName || ''}","${s.motherName || ''}","${s.dateOfBirth || ''}","${s.gender}","${s.religion}","${s.guardianPhone}","${s.presentAddress || ''}","${s.academicYear}","${s.department}","${s.className}","${s.shift}","${s.section}","${s.group}","${s.status}"`
      )
      .join('\n');
    const blob = new Blob([header + body], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `students_${institute.code}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !editTarget || !editForm) return;

    if ((masterConfig.generalConfig?.duplicateRollAllow || 'no') === 'no') {
      const cleanRoll = editForm.roll.trim();
      if (cleanRoll) {
        const collision = students.find(
          (s) =>
            s.id !== editTarget.id &&
            s.academicYear === editForm.academicYear &&
            s.department === editForm.department &&
            s.className === editForm.className &&
            s.shift === editForm.shift &&
            s.section === editForm.section &&
            s.roll.trim() === cleanRoll
        );
        if (collision) {
          setFeedback({
            type: 'error',
            text: tx(
              `Roll "${cleanRoll}" is already assigned to ${collision.name} in ${editForm.className} (${editForm.section}).`,
              `${editForm.className} (${editForm.section})-এ রোল "${cleanRoll}" ইতিমধ্যে ${collision.name}-এর জন্য ব্যবহৃত হয়েছে।`
            ),
          });
          return;
        }
      }
    }

    const cleanCode = editForm.studentCode.trim();
    if (!cleanCode) {
      setFeedback({
        type: 'error',
        text: tx('Student ID cannot be empty.', 'শিক্ষার্থীর আইডি ফাঁকা রাখা যাবে না।'),
      });
      return;
    }
    if (cleanCode !== editTarget.studentCode.trim()) {
      if (!isValidSixDigitStudentCode(cleanCode)) {
        setFeedback({
          type: 'error',
          text: tx(
            'Student ID must be exactly 6 digits (e.g. 260001).',
            'শিক্ষার্থীর আইডি অবশ্যই ৬ সংখ্যার হতে হবে (যেমন: 260001)।'
          ),
        });
        return;
      }
      const idCollision = students.find(
        (s) => s.id !== editTarget.id && s.studentCode.trim() === cleanCode
      );
      if (idCollision) {
        setFeedback({
          type: 'error',
          text: tx(
            `Student ID "${cleanCode}" is already assigned to ${idCollision.name}.`,
            `শিক্ষার্থীর আইডি "${cleanCode}" ইতিমধ্যে ${idCollision.name}-এর জন্য ব্যবহৃত হয়েছে।`
          ),
        });
        return;
      }
    }

    const cleanPhone = editForm.guardianPhone.trim();
    if (!isValidPhone11(cleanPhone)) {
      setFeedback({
        type: 'error',
        text: tx(
          'Mobile Number must be exactly 11 digits.',
          'মোবাইল নাম্বার অবশ্যই ১১ ডিজিটের হতে হবে।'
        ),
      });
      return;
    }

    if (editForm.roll.trim() && !/^\d+$/.test(editForm.roll.trim())) {
      setFeedback({
        type: 'error',
        text: tx(
          'Class Roll must contain digits only.',
          'রোলে শুধু সংখ্যা ব্যবহার করা যাবে।'
        ),
      });
      return;
    }

    if (
      hasDigitsInName(editForm.name) ||
      hasDigitsInName(editForm.fatherName || '') ||
      hasDigitsInName(editForm.motherName || '')
    ) {
      setFeedback({
        type: 'error',
        text: tx(
          'Student, Father, and Mother names cannot contain numbers.',
          'শিক্ষার্থী, পিতা বা মাতার নামে কোনো সংখ্যা ব্যবহার করা যাবে না।'
        ),
      });
      return;
    }

    const normalizedName = editForm.name.trim();
    const normalizedFather = (editForm.fatherName || '').trim();
    const normalizedMother = (editForm.motherName || '').trim();
    const normalizedEditForm: StudentRecord = {
      ...editForm,
      studentCode: cleanCode,
      roll: editForm.roll.trim(),
      name: normalizedName,
      nameBn: transliterateEnToBn(normalizedName),
      fatherName: normalizedFather,
      fatherNameBn: transliterateEnToBn(normalizedFather),
      motherName: normalizedMother,
      motherNameBn: transliterateEnToBn(normalizedMother),
      guardianName: normalizedFather || normalizedMother || editForm.guardianName,
      guardianPhone: cleanPhone,
      presentAddress: (editForm.presentAddress || '').trim(),
    };

    setSaving(true);
    setFeedback(null);
    try {
      const { allStudents, nextStats } = await updateOrMoveStudent(
        institute,
        currentUid,
        editTarget,
        normalizedEditForm
      );
      onStudentsUpdated(allStudents, nextStats);
      setEditTarget(null);
      setEditForm(null);
      setFeedback({
        type: 'success',
        text: tx(
          `Updated profile for ${normalizedEditForm.name}.`,
          `${normalizedEditForm.name}-এর প্রোফাইল আপডেট হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Failed to update student.', 'শিক্ষার্থীর তথ্য আপডেট করা যায়নি।'),
      });
    } finally {
      setSaving(false);
    }
  };

  const toggleSelectAll = () => {
    if (!canEdit) return;
    if (selectedIds.length === filtered.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((s) => s.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    if (!canEdit) return;
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handlePromoteSelected = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (selectedIds.length === 0) {
      setFeedback({
        type: 'error',
        text: tx(
          'Select at least one student to promote or transfer.',
          'শ্রেণি উত্তীর্ণ বা স্থানান্তরের জন্য অন্তত একজন শিক্ষার্থী নির্বাচন করুন।'
        ),
      });
      return;
    }

    if ((masterConfig.generalConfig?.duplicateRollAllow || 'no') === 'no') {
      const existingInTarget = new Set(
        students
          .filter(
            (s) =>
              !selectedIds.includes(s.id) &&
              s.academicYear === targetYear &&
              s.department === targetDept &&
              s.className === targetClass &&
              s.shift === targetShift &&
              s.section === targetSection
          )
          .map((s) => s.roll.trim())
      );
      const batchRolls = new Set<string>();
      for (const s of students) {
        if (!selectedIds.includes(s.id)) continue;
        const r = s.roll.trim();
        if (existingInTarget.has(r) || batchRolls.has(r)) {
          setFeedback({
            type: 'error',
            text: tx(
              `Roll "${r}" collides in destination ${targetClass} (${targetSection}). Allow duplicate rolls or adjust rolls first.`,
              `গন্তব্য শ্রেণি ${targetClass} (${targetSection})-এ রোল "${r}" ডুপ্লিকেট হচ্ছে।`
            ),
          });
          return;
        }
        batchRolls.add(r);
      }
    }

    setSaving(true);
    setFeedback(null);
    try {
      const { allStudents, nextStats } = await promoteStudentsBatch(
        institute,
        currentUid,
        selectedIds,
        {
          academicYear: targetYear,
          session: targetSession,
          department: targetDept,
          className: targetClass,
          shift: targetShift,
          section: targetSection,
          group: targetGroup,
        }
      );
      onStudentsUpdated(allStudents, nextStats);
      setSelectedIds([]);
      setFeedback({
        type: 'success',
        text: tx(
          `Promoted ${selectedIds.length.toLocaleString('en-US')} student(s) to ${targetDept} · ${targetClass} (${targetYear}).`,
          `${selectedIds.length.toLocaleString('en-US')} জন শিক্ষার্থীকে ${targetDept} · ${targetClass} (${targetYear})-এ উত্তীর্ণ করা হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Failed to promote students.', 'শিক্ষার্থীদের শ্রেণি উত্তীর্ণ করা যায়নি।'),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-slate-900">
            {mode === 'stu-promotion'
              ? tx('Student Promotion & Pushback', 'শিক্ষার্থী শ্রেণি উত্তীর্ণ ও স্থানান্তর')
              : tx('Student Directory & Summary Reports', 'শিক্ষার্থী তালিকা ও সারসংক্ষেপ রিপোর্ট')}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {mode === 'stu-promotion'
              ? tx(
                  'Select students from the current roster and move them to the next academic year, class, or section.',
                  'বর্তমান তালিকা থেকে শিক্ষার্থী নির্বাচন করে পরবর্তী শিক্ষাবর্ষ, শ্রেণি বা শাখায় স্থানান্তর করুন।'
                )
              : tx(
                  'Search, edit profiles, toggle active status, or inspect gender and religion summaries.',
                  'শিক্ষার্থী খুঁজুন, প্রোফাইল সম্পাদনা করুন বা লিঙ্গ ও ধর্মভিত্তিক সারসংক্ষেপ দেখুন।'
                )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {mode === 'stu-directory' && (
            <>
              <button
                type="button"
                onClick={handleExportCsv}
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
                <span>{tx('Print', 'প্রিন্ট')}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {!canEdit && (
        <div className="px-4 py-3 rounded-xl border bg-amber-50 border-amber-200 text-amber-800 text-xs font-medium">
          {mode === 'stu-promotion'
            ? tx(
                'View-only access: Student promotion is disabled for your role.',
                'শুধুমাত্র দেখার অনুমতি: আপনার রোলের জন্য শ্রেণি উত্তীর্ণ করা বন্ধ আছে।'
              )
            : tx(
                'View-only access: Editing student profiles is disabled for your role.',
                'শুধুমাত্র দেখার অনুমতি: আপনার রোলের জন্য শিক্ষার্থীর তথ্য পরিবর্তন বন্ধ আছে।'
              )}
        </div>
      )}

      {feedback && (
        <div
          className={`ip-anim-toast p-3.5 rounded-xl border text-xs font-medium flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {mode === 'stu-directory' && (
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-fit max-w-full">
          <button
            type="button"
            onClick={() => setSubTab('list')}
            className={`px-3 sm:px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
              subTab === 'list' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tx('Student List', 'শিক্ষার্থী তালিকা')} ({filtered.length.toLocaleString('en-US')})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('summary')}
            className={`px-3 sm:px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
              subTab === 'summary' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tx('Gender & Religion Summary', 'লিঙ্গ ও ধর্মভিত্তিক সারসংক্ষেপ')}
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
        <div className="lg:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tx(
              'Search name, ID, roll, or mobile...',
              'নাম, আইডি, রোল বা মোবাইল নম্বর দিয়ে খুঁজুন...'
            )}
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
        </div>
        <select
          value={yearFilter}
          onChange={(e) => setYearFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="ALL">{tx('All Years', 'সকল শিক্ষাবর্ষ')}</option>
          {masterConfig.academicYears.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="ALL">{tx('All Departments', 'সকল বিভাগ')}</option>
          {masterConfig.departments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="ALL">{tx('All Classes', 'সকল শ্রেণি')}</option>
          {masterConfig.classes.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <select
            value={sectionFilter}
            onChange={(e) => setSectionFilter(e.target.value)}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="ALL">{tx('Sec: All', 'শাখা: সব')}</option>
            {masterConfig.sections.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'active' | 'inactive')}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="ALL">{tx('All', 'সব')}</option>
            <option value="active">{tx('Active', 'সক্রিয়')}</option>
            <option value="inactive">{tx('Inactive', 'নিষ্ক্রিয়')}</option>
          </select>
        </div>
      </div>

      {students.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-lg mx-auto">
          <Users className="w-8 h-8 text-[#2563eb] mx-auto mb-3" />
          <h3 className="text-sm font-bold text-slate-900">
            {tx('No students enrolled yet', 'এখনো কোনো শিক্ষার্থী ভর্তি হয়নি')}
          </h3>
          <p className="text-xs text-slate-500 mt-1 mb-4">
            {tx(
              'Start by admitting students manually or uploading a CSV roster.',
              'ম্যানুয়ালি বা CSV ফাইল আপলোড করে শিক্ষার্থী ভর্তি শুরু করুন।'
            )}
          </p>
          {canEdit && (
            <button
              type="button"
              onClick={onGoEnroll}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
            >
              {tx('Go to Student Enrollment', 'শিক্ষার্থী ভর্তিতে যান')}
            </button>
          )}
        </div>
      ) : (
        <>
          {mode === 'stu-promotion' && canEdit && (
            <form
              onSubmit={handlePromoteSelected}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <ArrowRightLeft className="w-4 h-4 text-[#2563eb]" />
                  <h2 className="text-sm font-bold text-slate-900">
                    {tx('Target Class for Promotion', 'উত্তীর্ণের লক্ষ্য শ্রেণি')} (
                    {selectedIds.length.toLocaleString('en-US')} {tx('selected', 'নির্বাচিত')})
                  </h2>
                </div>
                <button
                  type="submit"
                  disabled={saving || selectedIds.length === 0}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-50 rounded-lg"
                >
                  {saving
                    ? tx('Promoting...', 'উত্তীর্ণ করা হচ্ছে...')
                    : `${tx('Promote Selected', 'নির্বাচিতদের উত্তীর্ণ করুন')} (${selectedIds.length.toLocaleString('en-US')})`}
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                <select
                  value={targetYear}
                  onChange={(e) => setTargetYear(e.target.value)}
                  className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {masterConfig.academicYears.map((y) => (
                    <option key={y} value={y}>
                      {tx('Year', 'সাল')}: {y}
                    </option>
                  ))}
                </select>
                <select
                  value={targetSession}
                  onChange={(e) => setTargetSession(e.target.value)}
                  className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {masterConfig.sessions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <select
                  value={targetDept}
                  onChange={(e) => setTargetDept(e.target.value)}
                  className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {masterConfig.departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <select
                  value={targetClass}
                  onChange={(e) => setTargetClass(e.target.value)}
                  className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {masterConfig.classes.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={targetShift}
                  onChange={(e) => setTargetShift(e.target.value)}
                  className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {masterConfig.shifts.map((sh) => (
                    <option key={sh} value={sh}>
                      {sh}
                    </option>
                  ))}
                </select>
                <select
                  value={targetSection}
                  onChange={(e) => setTargetSection(e.target.value)}
                  className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {masterConfig.sections.map((sec) => (
                    <option key={sec} value={sec}>
                      {tx('Sec', 'শাখা')} {sec}
                    </option>
                  ))}
                </select>
                <select
                  value={targetGroup}
                  onChange={(e) => setTargetGroup(e.target.value)}
                  className="px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {masterConfig.groups.map((grp) => (
                    <option key={grp} value={grp}>
                      {grp}
                    </option>
                  ))}
                </select>
              </div>
            </form>
          )}

          {mode === 'stu-directory' && subTab === 'summary' ? (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="md:hidden divide-y divide-slate-200">
                {summaryRows.map((r, i) => (
                  <div key={i} className="p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900">{r.className}</div>
                        <div className="text-[11px] text-slate-500">{r.department}</div>
                      </div>
                      <div className="text-right font-mono-num">
                        <span className="font-bold text-slate-900">
                          {tx('Total', 'মোট')}: {r.total.toLocaleString('en-US')}
                        </span>
                        <span className="text-emerald-700 ml-2">
                          ({tx('Active', 'সক্রিয়')}: {r.active.toLocaleString('en-US')})
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 text-[11px] bg-slate-50 rounded-lg p-2">
                      <div>
                        {tx('Male', 'ছাত্র')}: <strong className="font-mono-num">{r.male}</strong>
                      </div>
                      <div>
                        {tx('Female', 'ছাত্রী')}: <strong className="font-mono-num">{r.female}</strong>
                      </div>
                      <div>
                        {tx('Islam', 'ইসলাম')}: <strong className="font-mono-num">{r.islam}</strong>
                      </div>
                      <div>
                        {tx('Hinduism', 'হিন্দু')}: <strong className="font-mono-num">{r.hinduism}</strong>
                      </div>
                      <div>
                        {tx('Other', 'অন্যান্য')}: <strong className="font-mono-num">{r.otherReligion}</strong>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-3 px-4">{tx('Department', 'বিভাগ')}</th>
                      <th className="py-3 px-4">{tx('Class / Year', 'শ্রেণি / বর্ষ')}</th>
                      <th className="py-3 px-4 text-right">{tx('Total', 'মোট')}</th>
                      <th className="py-3 px-4 text-right">{tx('Active', 'সক্রিয়')}</th>
                      <th className="py-3 px-4 text-right">{tx('Male', 'ছাত্র')}</th>
                      <th className="py-3 px-4 text-right">{tx('Female', 'ছাত্রী')}</th>
                      <th className="py-3 px-4 text-right">{tx('Islam', 'ইসলাম')}</th>
                      <th className="py-3 px-4 text-right">{tx('Hinduism', 'হিন্দু')}</th>
                      <th className="py-3 px-4 text-right">{tx('Other', 'অন্যান্য')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {summaryRows.map((r, i) => (
                      <tr key={i}>
                        <td className="py-3 px-4 font-semibold text-slate-900">{r.department}</td>
                        <td className="py-3 px-4 text-slate-800">{r.className}</td>
                        <td className="py-3 px-4 text-right font-mono-num font-bold">
                          {r.total.toLocaleString('en-US')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num text-emerald-700">
                          {r.active.toLocaleString('en-US')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num">
                          {r.male.toLocaleString('en-US')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num">
                          {r.female.toLocaleString('en-US')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num">
                          {r.islam.toLocaleString('en-US')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num">
                          {r.hinduism.toLocaleString('en-US')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-num">
                          {r.otherReligion.toLocaleString('en-US')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {/* Mobile card list */}
              <div className="md:hidden divide-y divide-slate-200">
                {mode === 'stu-promotion' && canEdit && filtered.length > 0 && (
                  <label className="flex items-center gap-2.5 px-3.5 py-2.5 bg-slate-50 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={filtered.length > 0 && selectedIds.length === filtered.length}
                      onChange={toggleSelectAll}
                      className="accent-[#2563eb] w-4 h-4"
                    />
                    <span>
                      {tx('Select all filtered students', 'ফিল্টার করা সব শিক্ষার্থী নির্বাচন করুন')} ({filtered.length})
                    </span>
                  </label>
                )}
                {filtered.map((s) => (
                  <div key={s.id} className="p-3.5 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {mode === 'stu-promotion' && canEdit && (
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(s.id)}
                            onChange={() => toggleSelectOne(s.id)}
                            className="accent-[#2563eb] w-4 h-4 mt-0.5 shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate">{s.name}</div>
                          <div className="text-[11px] font-mono-num text-slate-500">
                            {s.studentCode} · {tx('Roll', 'রোল')} {s.roll}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-[11px] font-semibold ${
                            s.status === 'active' ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {s.status === 'active' ? tx('Active', 'সক্রিয়') : tx('Inactive', 'নিষ্ক্রিয়')}
                        </span>
                        {mode === 'stu-directory' && canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditTarget(s);
                              setEditForm({ ...s });
                            }}
                            className="p-1.5 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md"
                            aria-label={tx('Edit student', 'সম্পাদনা')}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {s.department} · {s.className} ({s.section}) · {s.academicYear} · {s.shift}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span>
                        {s.gender} · {s.religion}
                      </span>
                      <span className="font-mono-num">
                        {s.guardianName ? `${s.guardianName} · ` : ''}
                        {s.guardianPhone || '—'}
                      </span>
                    </div>
                  </div>
                ))}
                {filtered.length === 0 && (
                  <div className="py-8 px-4 text-center text-xs text-slate-500">
                    {tx(
                      'No students match the selected filters.',
                      'নির্বাচিত ফিল্টারের সাথে কোনো শিক্ষার্থী মেলেনি।'
                    )}
                  </div>
                )}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      {mode === 'stu-promotion' && canEdit && (
                        <th className="py-3 px-4 w-10">
                          <input
                            type="checkbox"
                            checked={filtered.length > 0 && selectedIds.length === filtered.length}
                            onChange={toggleSelectAll}
                            className="accent-[#2563eb]"
                          />
                        </th>
                      )}
                      <th className="py-3 px-4">{tx('Student ID', 'শিক্ষার্থী আইডি')}</th>
                      <th className="py-3 px-4">{tx('Roll', 'রোল')}</th>
                      <th className="py-3 px-4">{tx('Name', 'নাম')}</th>
                      <th className="py-3 px-4">{tx('Academic Info', 'একাডেমিক তথ্য')}</th>
                      <th className="py-3 px-4">{tx('Gender / Religion', 'লিঙ্গ / ধর্ম')}</th>
                      <th className="py-3 px-4">{tx('Guardian & Mobile', 'অভিভাবক ও মোবাইল')}</th>
                      <th className="py-3 px-4">{tx('Status', 'অবস্থা')}</th>
                      {mode === 'stu-directory' && canEdit && (
                        <th className="py-3 px-4 text-right">{tx('Edit', 'সম্পাদনা')}</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filtered.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50">
                        {mode === 'stu-promotion' && canEdit && (
                          <td className="py-3 px-4">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(s.id)}
                              onChange={() => toggleSelectOne(s.id)}
                              className="accent-[#2563eb]"
                            />
                          </td>
                        )}
                        <td className="py-3 px-4 font-mono-num font-semibold text-slate-800">
                          {s.studentCode}
                        </td>
                        <td className="py-3 px-4 font-mono-num">{s.roll}</td>
                        <td className="py-3 px-4 font-semibold text-slate-900">{s.name}</td>
                        <td className="py-3 px-4 text-slate-700">
                          <div>
                            {s.department} · {s.className} ({s.section})
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {s.academicYear} · {s.shift} · {s.group}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          {s.gender} · {s.religion}
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          <div>{s.guardianName || '—'}</div>
                          <div className="font-mono-num text-[11px] text-slate-500">
                            {s.guardianPhone || '—'}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-semibold">
                          <span
                            className={
                              s.status === 'active' ? 'text-emerald-700' : 'text-slate-400'
                            }
                          >
                            {s.status === 'active' ? tx('Active', 'সক্রিয়') : tx('Inactive', 'নিষ্ক্রিয়')}
                          </span>
                        </td>
                        {mode === 'stu-directory' && canEdit && (
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setEditTarget(s);
                                setEditForm({ ...s });
                              }}
                              className="p-1.5 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                    {filtered.length === 0 && (
                      <tr>
                        <td colSpan={9} className="py-8 text-center text-slate-500">
                          {tx(
                            'No students match the selected filters.',
                            'নির্বাচিত ফিল্টারের সাথে কোনো শিক্ষার্থী মেলেনি।'
                          )}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Edit Student Modal */}
      {canEdit && editTarget && editForm && (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4">
          <div className="ip-anim-modal bg-white border border-slate-200 rounded-2xl max-w-xl w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {tx('Edit Student Profile', 'শিক্ষার্থীর প্রোফাইল সম্পাদনা')}
                </h2>
                <p className="text-xs text-slate-500 font-mono-num">{editForm.studentCode}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditTarget(null);
                  setEditForm(null);
                }}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tx('Student ID (6 Digits)', 'শিক্ষার্থীর আইডি (৬ সংখ্যা)')}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={editForm.studentCode}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        studentCode: e.target.value.replace(/\D/g, '').slice(0, 6),
                      })
                    }
                    placeholder="260001"
                    className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tx('Roll', 'রোল')}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={editForm.roll}
                    onChange={(e) =>
                      setEditForm({ ...editForm, roll: sanitizeDigitsOnly(e.target.value) })
                    }
                    placeholder={tx('Enter roll', 'রোল লিখুন')}
                    className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tx('Student Name', 'শিক্ষার্থীর নাম')}
                  </label>
                  <input
                    type="text"
                    required
                    value={editForm.name}
                    onChange={(e) => {
                      const clean = sanitizeNameOnly(e.target.value);
                      setEditForm({
                        ...editForm,
                        name: clean,
                        nameBn: transliterateEnToBn(clean),
                      });
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                  {editForm.name.trim() && (
                    <div className="mt-1 text-[11px] text-emerald-700">
                      বাংলা: {transliterateEnToBn(editForm.name)}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tx("Father's Name", 'পিতার নাম')}
                  </label>
                  <input
                    type="text"
                    value={editForm.fatherName || ''}
                    onChange={(e) => {
                      const clean = sanitizeNameOnly(e.target.value);
                      setEditForm({
                        ...editForm,
                        fatherName: clean,
                        fatherNameBn: transliterateEnToBn(clean),
                      });
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                  {(editForm.fatherName || '').trim() && (
                    <div className="mt-1 text-[11px] text-emerald-700">
                      বাংলা: {transliterateEnToBn(editForm.fatherName || '')}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tx("Mother's Name", 'মাতার নাম')}
                  </label>
                  <input
                    type="text"
                    value={editForm.motherName || ''}
                    onChange={(e) => {
                      const clean = sanitizeNameOnly(e.target.value);
                      setEditForm({
                        ...editForm,
                        motherName: clean,
                        motherNameBn: transliterateEnToBn(clean),
                      });
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                  {(editForm.motherName || '').trim() && (
                    <div className="mt-1 text-[11px] text-emerald-700">
                      বাংলা: {transliterateEnToBn(editForm.motherName || '')}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tx('Date of Birth', 'জন্ম তারিখ')}
                  </label>
                  <input
                    type="date"
                    value={editForm.dateOfBirth || ''}
                    onChange={(e) => setEditForm({ ...editForm, dateOfBirth: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {tx('Gender', 'জেন্ডার')}
                    </label>
                    <select
                      value={editForm.gender === 'Female' ? 'Female' : 'Male'}
                      onChange={(e) =>
                        setEditForm({ ...editForm, gender: e.target.value as StudentGender })
                      }
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="Male">{tx('Male', 'মেল (ছেলে)')}</option>
                      <option value="Female">{tx('Female', 'ফিমেল (মেয়ে)')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {tx('Religion', 'ধর্ম')}
                    </label>
                    <select
                      value={
                        editForm.religion === 'Hinduism' ||
                        editForm.religion === 'Christianity' ||
                        editForm.religion === 'Buddhism'
                          ? editForm.religion
                          : 'Islam'
                      }
                      onChange={(e) =>
                        setEditForm({ ...editForm, religion: e.target.value as StudentReligion })
                      }
                      className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="Islam">{tx('Islam', 'ইসলাম')}</option>
                      <option value="Hinduism">{tx('Hinduism', 'হিন্দু')}</option>
                      <option value="Christianity">{tx('Christianity', 'খ্রিস্টান')}</option>
                      <option value="Buddhism">{tx('Buddhism', 'বৌদ্ধ')}</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tx('Mobile Number', 'মোবাইল নাম্বার')}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={11}
                    value={editForm.guardianPhone}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        guardianPhone: sanitizePhoneInput(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tx('Address', 'অ্যাড্রেস')}
                  </label>
                  <input
                    type="text"
                    value={editForm.presentAddress || ''}
                    onChange={(e) => setEditForm({ ...editForm, presentAddress: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tx('Department', 'বিভাগ')}
                  </label>
                  <select
                    value={editForm.department}
                    onChange={(e) => setEditForm({ ...editForm, department: e.target.value })}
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tx('Class', 'শ্রেণি')}
                  </label>
                  <select
                    value={editForm.className}
                    onChange={(e) => setEditForm({ ...editForm, className: e.target.value })}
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tx('Section', 'শাখা')}
                  </label>
                  <select
                    value={editForm.section}
                    onChange={(e) => setEditForm({ ...editForm, section: e.target.value })}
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tx('Category', 'ক্যাটাগরি')}
                  </label>
                  <select
                    value={editForm.category}
                    onChange={(e) =>
                      setEditForm({ ...editForm, category: e.target.value as StudentCategory })
                    }
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="General">{tx('General', 'সাধারণ')}</option>
                    <option value="Scholarship">{tx('Scholarship', 'বৃত্তিপ্রাপ্ত')}</option>
                    <option value="Special">{tx('Special', 'বিশেষ')}</option>
                    <option value="Residential">{tx('Residential', 'আবাসিক')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {tx('Status', 'অবস্থা')}
                  </label>
                  <select
                    value={editForm.status}
                    onChange={(e) =>
                      setEditForm({ ...editForm, status: e.target.value as 'active' | 'inactive' })
                    }
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="active">{tx('Active', 'সক্রিয়')}</option>
                    <option value="inactive">{tx('Inactive (TC/Drop)', 'নিষ্ক্রিয় (TC/ড্রপ)')}</option>
                  </select>
                </div>
              </div>

              <div className="pt-3 flex justify-end gap-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setEditTarget(null);
                    setEditForm(null);
                  }}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                >
                  {tx('Cancel', 'বাতিল')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
                >
                  {saving ? tx('Saving...', 'সংরক্ষণ হচ্ছে...') : tx('Save Changes', 'পরিবর্তন সংরক্ষণ')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
