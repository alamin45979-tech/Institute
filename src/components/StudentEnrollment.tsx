import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Plus, Save, Trash2, Upload, UserPlus } from 'lucide-react';
import { enrollStudentsBatch } from '../services/studentService';
import { useLanguage } from '../lib/i18n';
import type {
  AcademicMasterPayload,
  Institute,
  InstituteStats,
  StudentCategory,
  StudentGender,
  StudentRecord,
  StudentReligion,
} from '../types/portal';

interface StudentEnrollmentProps {
  institute: Institute;
  currentUid: string;
  canEdit?: boolean;
  masterConfig: AcademicMasterPayload;
  students?: StudentRecord[];
  existingStudentsCount: number;
  initialTab?: 'manual' | 'csv';
  onEnrolled: (allStudents: StudentRecord[], nextStats: InstituteStats) => void;
}

interface DraftStudentRow {
  tempId: string;
  studentCode: string;
  roll: string;
  name: string;
  gender: StudentGender;
  religion: StudentReligion;
  guardianName: string;
  guardianPhone: string;
  dateOfBirth: string;
}

function createEmptyRow(index: number): DraftStudentRow {
  return {
    tempId: `draft_${Date.now()}_${index}`,
    studentCode: '',
    roll: String(index + 1),
    name: '',
    gender: 'Male',
    religion: 'Islam',
    guardianName: '',
    guardianPhone: '',
    dateOfBirth: '',
  };
}

export const StudentEnrollment: React.FC<StudentEnrollmentProps> = ({
  institute,
  currentUid,
  canEdit = true,
  masterConfig,
  students = [],
  existingStudentsCount,
  initialTab,
  onEnrolled,
}) => {
  const { tx } = useLanguage();
  const [tab, setTab] = useState<'manual' | 'csv'>(initialTab || 'manual');

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);
  const [academicYear, setAcademicYear] = useState(
    masterConfig.activeYear || masterConfig.academicYears[0] || '2026'
  );
  const [session, setSession] = useState(masterConfig.sessions[0] || 'N/A');
  const [department, setDepartment] = useState(masterConfig.departments[0] || 'School');
  const [className, setClassName] = useState(masterConfig.classes[0] || 'Six');
  const [shift, setShift] = useState(masterConfig.shifts[0] || 'Day');
  const [section, setSection] = useState(masterConfig.sections[0] || 'A');
  const [group, setGroup] = useState(masterConfig.groups[0] || 'Common');
  const [category, setCategory] = useState<StudentCategory>('General');
  const [idMode, setIdMode] = useState<'auto' | 'custom'>('auto');

  const [rows, setRows] = useState<DraftStudentRow[]>([createEmptyRow(0)]);
  const [csvRows, setCsvRows] = useState<DraftStudentRow[]>([]);
  const [csvFileName, setCsvFileName] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const remainingQuota = Math.max(0, institute.studentLimit - existingStudentsCount);

  const makeAutoStudentCode = (idx: number) => {
    const yr = academicYear.replace(/[^0-9]/g, '').slice(-2) || '26';
    const seq = String(existingStudentsCount + idx + 1).padStart(4, '0');
    return `${institute.code}-${yr}${seq}`;
  };

  const updateRow = (tempId: string, patch: Partial<DraftStudentRow>) => {
    setRows((prev) => prev.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r)));
  };

  const addDraftRow = () => {
    setRows((prev) => [...prev, createEmptyRow(prev.length)]);
  };

  const removeDraftRow = (tempId: string) => {
    if (rows.length <= 1) return;
    setRows((prev) => prev.filter((r) => r.tempId !== tempId));
  };

  const buildRecordsFromDrafts = (drafts: DraftStudentRow[]): StudentRecord[] => {
    const today = new Date().toISOString().slice(0, 10);
    return drafts.map((d, idx) => ({
      id: `stu_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      studentCode:
        idMode === 'custom' && d.studentCode.trim()
          ? d.studentCode.trim()
          : makeAutoStudentCode(idx),
      roll: d.roll.trim() || String(idx + 1),
      name: d.name.trim(),
      gender: d.gender,
      religion: d.religion,
      category,
      academicYear,
      session,
      department,
      className,
      shift,
      section,
      group,
      guardianName: d.guardianName.trim(),
      guardianPhone: d.guardianPhone.trim(),
      dateOfBirth: d.dateOfBirth,
      admissionDate: today,
      status: 'active',
    }));
  };

  const validateDuplicateRolls = (records: StudentRecord[]): string | null => {
    if ((masterConfig.generalConfig?.duplicateRollAllow || 'no') !== 'no') return null;
    const existingRolls = new Set(
      students
        .filter(
          (s) =>
            s.academicYear === academicYear &&
            s.department === department &&
            s.className === className &&
            s.shift === shift &&
            s.section === section
        )
        .map((s) => s.roll.trim())
    );
    const batchRolls = new Set<string>();
    for (const r of records) {
      const roll = r.roll.trim();
      if (existingRolls.has(roll) || batchRolls.has(roll)) {
        return roll;
      }
      batchRolls.add(roll);
    }
    return null;
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const validDrafts = rows.filter((r) => r.name.trim().length >= 2);
    if (validDrafts.length === 0) {
      setFeedback({
        type: 'error',
        text: tx(
          'Enter at least one student with a valid name.',
          'অন্তত একজন শিক্ষার্থীর সঠিক নাম লিখুন।'
        ),
      });
      return;
    }

    const records = buildRecordsFromDrafts(validDrafts);
    const dupRoll = validateDuplicateRolls(records);
    if (dupRoll) {
      setFeedback({
        type: 'error',
        text: tx(
          `Duplicate roll "${dupRoll}" is not allowed in ${className} (${section}). Disable this check or allow duplicate rolls in Master Settings.`,
          `${className} (${section})-এ রোল "${dupRoll}" ইতিমধ্যে বিদ্যমান। মাস্টার সেটিংসে ডুপ্লিকেট রোল বন্ধ রয়েছে।`
        ),
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const { allStudents, nextStats } = await enrollStudentsBatch(institute, currentUid, records);
      onEnrolled(allStudents, nextStats);
      setRows([createEmptyRow(0)]);
      setFeedback({
        type: 'success',
        text: tx(
          `Successfully enrolled ${records.length.toLocaleString('en-US')} student(s) into ${department} · ${className} (${section}).`,
          `${records.length.toLocaleString('en-US')} জন শিক্ষার্থীকে ${department} · ${className} (${section})-এ সফলভাবে ভর্তি করা হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Failed to enroll students.', 'শিক্ষার্থী ভর্তি করা যায়নি।'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadTemplate = () => {
    const header = 'Roll,Name,Gender,Religion,GuardianName,GuardianPhone,StudentID,DateOfBirth\n';
    const sample =
      '1,Abdullah Al Mamun,Male,Islam,Md. Rafiqul Islam,01711000111,,2012-03-14\n' +
      '2,Nusrat Jahan,Female,Islam,Md. Kamal Uddin,01811000222,,2012-07-21\n';
    const blob = new Blob([header + sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `student_enrollment_template_${institute.code}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const parseCsvText = (text: string) => {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      setFeedback({
        type: 'error',
        text: tx(
          'CSV must contain a header row and at least one student row.',
          'CSV ফাইলে হেডার সারি এবং অন্তত একটি শিক্ষার্থীর তথ্য থাকতে হবে।'
        ),
      });
      return;
    }
    const parsed: DraftStudentRow[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const [roll, name, genderRaw, religionRaw, guardianName, guardianPhone, customId, dob] = cols;
      if (!name) continue;
      const gender: StudentGender =
        genderRaw === 'Female' || genderRaw === 'Other' ? genderRaw : 'Male';
      const religion: StudentReligion =
        religionRaw === 'Hinduism' ||
        religionRaw === 'Christianity' ||
        religionRaw === 'Buddhism' ||
        religionRaw === 'Other'
          ? religionRaw
          : 'Islam';
      parsed.push({
        tempId: `csv_${i}_${Date.now()}`,
        roll: roll || String(i),
        name,
        gender,
        religion,
        guardianName: guardianName || '',
        guardianPhone: guardianPhone || '',
        studentCode: customId || '',
        dateOfBirth: dob || '',
      });
    }
    setCsvRows(parsed);
    setFeedback(null);
  };

  const handleCsvFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canEdit) return;
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        parseCsvText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleImportCsv = async () => {
    if (!canEdit || csvRows.length === 0) return;
    const records = buildRecordsFromDrafts(csvRows);
    const dupRoll = validateDuplicateRolls(records);
    if (dupRoll) {
      setFeedback({
        type: 'error',
        text: tx(
          `Duplicate roll "${dupRoll}" found for ${className} (${section}). Resolve duplicates or change General Configuration.`,
          `${className} (${section})-এ ডুপ্লিকেট রোল "${dupRoll}" পাওয়া গেছে।`
        ),
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const { allStudents, nextStats } = await enrollStudentsBatch(institute, currentUid, records);
      onEnrolled(allStudents, nextStats);
      setCsvRows([]);
      setCsvFileName('');
      setFeedback({
        type: 'success',
        text: tx(
          `Imported ${records.length.toLocaleString('en-US')} student(s) from CSV into ${department} · ${className}.`,
          `CSV থেকে ${records.length.toLocaleString('en-US')} জন শিক্ষার্থীকে ${department} · ${className}-এ ইমপোর্ট করা হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : tx('Failed to import CSV.', 'CSV ইমপোর্ট করা যায়নি।'),
      });
    } finally {
      setSaving(false);
    }
  };

  const quotaPct = useMemo(() => {
    if (!institute.studentLimit) return 0;
    return Math.min(100, Math.round((existingStudentsCount / institute.studentLimit) * 100));
  }, [existingStudentsCount, institute.studentLimit]);

  return (
    <div className="space-y-6">
      {/* Header & Quota Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-slate-900">
            {tx('Student Enrollment', 'শিক্ষার্থী ভর্তি')}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {tx(
              'Admit individual students or import bulk rosters via CSV under configured academic combinations.',
              'নির্ধারিত শ্রেণি ও শাখায় এককভাবে শিক্ষার্থী ভর্তি করুন অথবা CSV ফাইল থেকে একসাথে ইমপোর্ট করুন।'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 sm:gap-4">
          <div className="text-left sm:text-right">
            <div className="text-xs text-slate-500">{tx('Seat Usage', 'আসন ব্যবহার')}</div>
            <div className="text-sm font-bold font-mono-num text-slate-900">
              {existingStudentsCount.toLocaleString('en-US')} /{' '}
              {institute.studentLimit.toLocaleString('en-US')} (
              {remainingQuota.toLocaleString('en-US')} {tx('left', 'বাকি')})
            </div>
          </div>
          <div className="w-24 h-2 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full ${quotaPct >= 90 ? 'bg-amber-500' : 'bg-[#2563eb]'}`}
              style={{ width: `${quotaPct}%` }}
            />
          </div>
        </div>
      </div>

      {!canEdit && (
        <div className="px-4 py-3 rounded-xl border bg-amber-50 border-amber-200 text-amber-800 text-xs font-medium">
          {tx(
            'View-only access: New student enrollment is disabled for your role.',
            'শুধুমাত্র দেখার অনুমতি: আপনার রোলের জন্য নতুন শিক্ষার্থী ভর্তি বন্ধ আছে।'
          )}
        </div>
      )}

      {/* Mode Switch */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-fit max-w-full">
        <button
          type="button"
          onClick={() => setTab('manual')}
          className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
            tab === 'manual' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <UserPlus className="w-3.5 h-3.5" />
          <span>{tx('Manual Entry', 'ম্যানুয়াল ভর্তি')}</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('csv')}
          className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
            tab === 'csv' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          <span>{tx('Bulk CSV Import', 'বাল্ক CSV ইমপোর্ট')}</span>
        </button>
      </div>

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

      {/* Academic Selection Filter Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
        <h2 className="text-xs font-bold text-slate-700 mb-3">
          {tx('Target Academic Placement', 'নির্ধারিত একাডেমিক শ্রেণি ও শাখা')}
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {tx('Academic Year', 'শিক্ষাবর্ষ')}
            </label>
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
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {tx('Session', 'সেশন')}
            </label>
            <select
              value={session}
              onChange={(e) => setSession(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {masterConfig.sessions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {tx('Department', 'বিভাগ')}
            </label>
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
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {tx('Class / Year', 'শ্রেণি / বর্ষ')}
            </label>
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
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {tx('Shift', 'শিফট')}
            </label>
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
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {tx('Section', 'শাখা')}
            </label>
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
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {tx('Group', 'গ্রুপ')}
            </label>
            <select
              value={group}
              onChange={(e) => setGroup(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {masterConfig.groups.map((grp) => (
                <option key={grp} value={grp}>
                  {grp}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {tx('Category', 'ক্যাটাগরি')}
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as StudentCategory)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="General">{tx('General', 'সাধারণ')}</option>
              <option value="Scholarship">{tx('Scholarship', 'বৃত্তিপ্রাপ্ত')}</option>
              <option value="Special">{tx('Special', 'বিশেষ')}</option>
              <option value="Residential">{tx('Residential', 'আবাসিক')}</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              {tx('ID Generation', 'আইডি তৈরির ধরন')}
            </label>
            <select
              value={idMode}
              onChange={(e) => setIdMode(e.target.value as 'auto' | 'custom')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="auto">{tx('Auto ID', 'অটো আইডি')}</option>
              <option value="custom">{tx('Custom ID', 'কাস্টম আইডি')}</option>
            </select>
          </div>
        </div>
      </div>

      {tab === 'manual' ? (
        <form key="manual" onSubmit={handleSaveManual} className="ip-anim-screen space-y-4">
          <div className="space-y-3">
            {rows.map((row, idx) => (
              <div
                key={row.tempId}
                className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    {tx('Student', 'শিক্ষার্থী')} #{(idx + 1).toLocaleString('en-US')}
                  </span>
                  {rows.length > 1 && canEdit && (
                    <button
                      type="button"
                      onClick={() => removeDraftRow(row.tempId)}
                      className="text-xs text-rose-600 hover:text-rose-700 inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{tx('Remove', 'মুছুন')}</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      {tx('Student Name *', 'শিক্ষার্থীর নাম *')}
                    </label>
                    <input
                      type="text"
                      required
                      disabled={!canEdit}
                      value={row.name}
                      onChange={(e) => updateRow(row.tempId, { name: e.target.value })}
                      placeholder={tx('Full name', 'পূর্ণ নাম')}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      {tx('Class Roll *', 'শ্রেণি রোল *')}
                    </label>
                    <input
                      type="text"
                      required
                      disabled={!canEdit}
                      value={row.roll}
                      onChange={(e) => updateRow(row.tempId, { roll: e.target.value })}
                      className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      {idMode === 'custom'
                        ? tx('Custom Student ID *', 'কাস্টম শিক্ষার্থী আইডি *')
                        : tx('Auto Student ID', 'অটো শিক্ষার্থী আইডি')}
                    </label>
                    <input
                      type="text"
                      disabled={!canEdit || idMode === 'auto'}
                      required={idMode === 'custom'}
                      value={idMode === 'auto' ? makeAutoStudentCode(idx) : row.studentCode}
                      onChange={(e) => updateRow(row.tempId, { studentCode: e.target.value })}
                      placeholder="e.g. 2026001"
                      className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg disabled:bg-slate-50 disabled:text-slate-500"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        {tx('Gender', 'লিঙ্গ')}
                      </label>
                      <select
                        disabled={!canEdit}
                        value={row.gender}
                        onChange={(e) =>
                          updateRow(row.tempId, { gender: e.target.value as StudentGender })
                        }
                        className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
                      >
                        <option value="Male">{tx('Male', 'ছাত্র')}</option>
                        <option value="Female">{tx('Female', 'ছাত্রী')}</option>
                        <option value="Other">{tx('Other', 'অন্যান্য')}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 mb-1">
                        {tx('Religion', 'ধর্ম')}
                      </label>
                      <select
                        disabled={!canEdit}
                        value={row.religion}
                        onChange={(e) =>
                          updateRow(row.tempId, { religion: e.target.value as StudentReligion })
                        }
                        className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white disabled:bg-slate-50"
                      >
                        <option value="Islam">{tx('Islam', 'ইসলাম')}</option>
                        <option value="Hinduism">{tx('Hinduism', 'হিন্দু')}</option>
                        <option value="Christianity">{tx('Christianity', 'খ্রিস্টান')}</option>
                        <option value="Buddhism">{tx('Buddhism', 'বৌদ্ধ')}</option>
                        <option value="Other">{tx('Other', 'অন্যান্য')}</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      {tx('Guardian Name', 'অভিভাবকের নাম')}
                    </label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={row.guardianName}
                      onChange={(e) => updateRow(row.tempId, { guardianName: e.target.value })}
                      placeholder={tx('Father / Mother / Guardian', 'পিতা / মাতা / অভিভাবক')}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      {tx('Guardian Mobile', 'অভিভাবকের মোবাইল')}
                    </label>
                    <input
                      type="text"
                      disabled={!canEdit}
                      value={row.guardianPhone}
                      onChange={(e) => updateRow(row.tempId, { guardianPhone: e.target.value })}
                      placeholder="017..."
                      className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      {tx('Date of Birth', 'জন্ম তারিখ')}
                    </label>
                    <input
                      type="date"
                      disabled={!canEdit}
                      value={row.dateOfBirth}
                      onChange={(e) => updateRow(row.tempId, { dateOfBirth: e.target.value })}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg disabled:bg-slate-50"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {canEdit && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={addDraftRow}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{tx('Add Another Student', 'আরও শিক্ষার্থী যোগ করুন')}</span>
              </button>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-60 rounded-lg"
              >
                <Save className="w-4 h-4" />
                <span>
                  {saving
                    ? tx('Saving...', 'সংরক্ষণ হচ্ছে...')
                    : `${tx('Save Enrolled', 'ভর্তি সংরক্ষণ করুন')} (${rows.length.toLocaleString('en-US')})`}
                </span>
              </button>
            </div>
          )}
        </form>
      ) : (
        <div key="csv" className="ip-anim-screen bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {tx('Upload Student Roster (CSV)', 'শিক্ষার্থী তালিকা আপলোড (CSV)')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {tx(
                  'Download the CSV template, fill student rows in Excel or Google Sheets, and upload.',
                  'CSV টেমপ্লেট ডাউনলোড করে Excel বা Google Sheets-এ তথ্য পূরণ করে আপলোড করুন।'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#1e3a8a] bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{tx('Download CSV Template', 'CSV টেমপ্লেট ডাউনলোড')}</span>
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
            <label
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-300 rounded-lg ${
                canEdit ? 'hover:bg-slate-100 cursor-pointer' : 'opacity-50 cursor-not-allowed'
              }`}
            >
              <Upload className="w-4 h-4" />
              <span>
                {csvFileName
                  ? `${tx('Selected', 'নির্বাচিত')}: ${csvFileName}`
                  : tx('Choose CSV File', 'CSV ফাইল বাছাই করুন')}
              </span>
              <input
                type="file"
                accept=".csv,.txt"
                disabled={!canEdit}
                onChange={handleCsvFileChange}
                className="hidden"
              />
            </label>
            {csvRows.length > 0 && (
              <span className="text-xs font-medium text-emerald-700">
                {csvRows.length.toLocaleString('en-US')}{' '}
                {tx('student row(s) ready for import', 'জন শিক্ষার্থীর সারি ইমপোর্টের জন্য প্রস্তুত')}
              </span>
            )}
          </div>

          {csvRows.length > 0 && (
            <>
              <div className="md:hidden divide-y divide-slate-200 border border-slate-200 rounded-lg">
                {csvRows.slice(0, 25).map((r) => (
                  <div key={r.tempId} className="p-3 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{r.name}</span>
                      <span className="font-mono-num text-[11px] font-semibold text-[#1e3a8a] bg-blue-50 px-2 py-0.5 rounded">
                        {tx('Roll', 'রোল')} {r.roll}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>{r.gender} · {r.religion}</span>
                      {r.guardianName && <span>{tx('Guardian', 'অভিভাবক')}: {r.guardianName}</span>}
                      {r.guardianPhone && <span className="font-mono-num">{r.guardianPhone}</span>}
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <th className="py-2 px-3">{tx('Roll', 'রোল')}</th>
                      <th className="py-2 px-3">{tx('Name', 'নাম')}</th>
                      <th className="py-2 px-3">{tx('Gender', 'লিঙ্গ')}</th>
                      <th className="py-2 px-3">{tx('Religion', 'ধর্ম')}</th>
                      <th className="py-2 px-3">{tx('Guardian', 'অভিভাবক')}</th>
                      <th className="py-2 px-3">{tx('Mobile', 'মোবাইল')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {csvRows.slice(0, 25).map((r) => (
                      <tr key={r.tempId}>
                        <td className="py-2 px-3 font-mono-num">{r.roll}</td>
                        <td className="py-2 px-3 font-medium text-slate-900">{r.name}</td>
                        <td className="py-2 px-3">{r.gender}</td>
                        <td className="py-2 px-3">{r.religion}</td>
                        <td className="py-2 px-3">{r.guardianName || '—'}</td>
                        <td className="py-2 px-3 font-mono-num">{r.guardianPhone || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {canEdit && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleImportCsv}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-60 rounded-lg"
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {saving
                        ? tx('Importing...', 'ইমপোর্ট হচ্ছে...')
                        : `${tx('Import', 'ইমপোর্ট করুন')} ${csvRows.length.toLocaleString('en-US')} ${tx('Students', 'জন শিক্ষার্থী')}`}
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
