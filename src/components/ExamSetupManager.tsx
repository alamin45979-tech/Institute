import React, { useEffect, useState } from 'react';
import {
  Award,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Edit3,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { DEFAULT_CGPA4_RULES, DEFAULT_GPA5_RULES } from '../lib/defaults';
import { saveExamSetup } from '../services/examService';
import { useLanguage } from '../lib/i18n';
import type {
  AcademicMasterPayload,
  ExamSetupPayload,
  ExamTermRecord,
  ExamType,
  GradeRuleItem,
  GradingScale,
  Institute,
  InstituteStats,
} from '../types/portal';

interface ExamSetupManagerProps {
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  examSetup: ExamSetupPayload;
  onExamSetupUpdated: (nextSetup: ExamSetupPayload, nextStats: InstituteStats) => void;
  onGoMarks: () => void;
  initialSubTab?: 'terms' | 'grading';
  defaultExamType?: ExamType;
}

const EXAM_TYPES: ExamType[] = [
  'Class Test',
  'Half-Yearly',
  'Annual / Final',
  'Pre-Test',
  'In-Course',
];

export const ExamSetupManager: React.FC<ExamSetupManagerProps> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  examSetup,
  onExamSetupUpdated,
  onGoMarks,
  initialSubTab,
  defaultExamType,
}) => {
  const { tx } = useLanguage();
  const [subTab, setSubTab] = useState<'terms' | 'grading'>(initialSubTab || 'terms');
  const [exams, setExams] = useState<ExamTermRecord[]>(examSetup.exams);
  const [gradingScale, setGradingScale] = useState<GradingScale>(examSetup.gradingScale);
  const [gradeRules, setGradeRules] = useState<GradeRuleItem[]>(examSetup.gradeRules);

  // Form state for adding / editing an exam term
  const defaultYear = masterConfig.activeYear || masterConfig.academicYears[0] || '2026';
  const defaultDept = masterConfig.departments[0] || 'School';

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [examType, setExamType] = useState<ExamType>(defaultExamType || 'Half-Yearly');
  const [academicYear, setAcademicYear] = useState(defaultYear);
  const [department, setDepartment] = useState(defaultDept);
  const [startDate, setStartDate] = useState(`${defaultYear}-06-15`);
  const [endDate, setEndDate] = useState(`${defaultYear}-06-30`);
  const [passMode, setPassMode] = useState<'total' | 'component'>('total');
  const [active, setActive] = useState(true);

  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  useEffect(() => {
    if (defaultExamType && !editingId) {
      setExamType(defaultExamType);
    }
  }, [defaultExamType, editingId]);

  useEffect(() => {
    setExams(examSetup.exams);
    setGradingScale(examSetup.gradingScale);
    setGradeRules(examSetup.gradeRules);
  }, [examSetup]);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setExamType(defaultExamType || 'Half-Yearly');
    setAcademicYear(defaultYear);
    setDepartment(defaultDept);
    setStartDate(`${defaultYear}-06-15`);
    setEndDate(`${defaultYear}-06-30`);
    setPassMode('total');
    setActive(true);
  };

  const persistSetup = async (
    nextExams: ExamTermRecord[],
    nextScale: GradingScale,
    nextRules: GradeRuleItem[],
    successMsg: string
  ) => {
    if (!canEdit) return;
    setSaving(true);
    setFeedback(null);
    try {
      const normalizedRules = [...nextRules].sort((a, b) => b.minPct - a.minPct);
      const payload: ExamSetupPayload = {
        ...examSetup,
        gradingScale: nextScale,
        gradeRules: normalizedRules,
        exams: nextExams,
      };
      const res = await saveExamSetup(institute, currentUid, payload);
      setExams(res.examSetup.exams);
      setGradingScale(res.examSetup.gradingScale);
      setGradeRules(res.examSetup.gradeRules);
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setFeedback({ type: 'success', text: successMsg });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Unable to save exam configuration.', 'পরীক্ষার কনফিগারেশন সংরক্ষণ করা যায়নি।'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const cleanTitle = title.trim();
    if (cleanTitle.length < 2) {
      setFeedback({
        type: 'error',
        text: tx('Please enter an examination title.', 'অনুগ্রহ করে পরীক্ষার শিরোনাম লিখুন।'),
      });
      return;
    }

    let nextExams: ExamTermRecord[];
    if (editingId) {
      nextExams = exams.map((item) =>
        item.id === editingId
          ? {
              ...item,
              title: cleanTitle,
              examType,
              academicYear,
              department,
              startDate,
              endDate,
              passMode,
              active,
            }
          : item
      );
    } else {
      const newId = `exm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const newTerm: ExamTermRecord = {
        id: newId,
        academicYear,
        department,
        title: cleanTitle,
        examType,
        startDate,
        endDate,
        passMode,
        published: false,
        active,
      };
      nextExams = [newTerm, ...exams];
    }

    await persistSetup(
      nextExams,
      gradingScale,
      gradeRules,
      editingId
        ? tx('Exam term updated successfully.', 'পরীক্ষার তথ্য সফলভাবে আপডেট হয়েছে।')
        : tx('New exam term created and synced.', 'নতুন পরীক্ষা তৈরি ও সিঙ্ক করা হয়েছে।')
    );
    resetForm();
  };

  const startEdit = (term: ExamTermRecord) => {
    setEditingId(term.id);
    setTitle(term.title);
    setExamType(term.examType);
    setAcademicYear(term.academicYear);
    setDepartment(term.department);
    setStartDate(term.startDate);
    setEndDate(term.endDate);
    setPassMode(term.passMode);
    setActive(term.active);
    setConfirmDeleteId(null);
    setSubTab('terms');
  };

  const handleToggleActive = async (termId: string) => {
    if (!canEdit) return;
    const nextExams = exams.map((item) =>
      item.id === termId ? { ...item, active: !item.active } : item
    );
    await persistSetup(
      nextExams,
      gradingScale,
      gradeRules,
      tx('Exam active status updated.', 'পরীক্ষার সক্রিয় অবস্থা আপডেট হয়েছে।')
    );
  };

  const handleDeleteTerm = async (termId: string) => {
    if (!canEdit) return;
    const nextExams = exams.filter((item) => item.id !== termId);
    setConfirmDeleteId(null);
    if (editingId === termId) resetForm();
    await persistSetup(
      nextExams,
      gradingScale,
      gradeRules,
      tx('Exam term removed.', 'পরীক্ষা মুছে ফেলা হয়েছে।')
    );
  };

  const handleSwitchScale = (scale: GradingScale) => {
    setGradingScale(scale);
    const preset = scale === 'cgpa4' ? DEFAULT_CGPA4_RULES : DEFAULT_GPA5_RULES;
    setGradeRules(preset.map((r) => ({ ...r })));
  };

  const handleRuleChange = (index: number, field: keyof GradeRuleItem, val: string) => {
    setGradeRules((prev) =>
      prev.map((rule, idx) => {
        if (idx !== index) return rule;
        if (field === 'grade') return { ...rule, grade: val };
        const num = Number(val);
        return { ...rule, [field]: Number.isFinite(num) ? Math.max(0, num) : 0 };
      })
    );
  };

  const activeCount = exams.filter((e) => e.active).length;

  return (
    <div className="space-y-5">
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

      {/* Header & Tabs */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-slate-900">
            {tx('Class Test, Semester & Grading Setup', 'ক্লাস টেস্ট, সেমিস্টার ও গ্রেডিং সেটআপ')}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {tx(
              'Configure exam terms, component pass rules, and GPA 5.00 or CGPA 4.00 grading scales.',
              'পরীক্ষার ধরন, অংশভিত্তিক পাস নিয়ম এবং GPA 5.00 বা CGPA 4.00 গ্রেডিং স্কেল নির্ধারণ করুন।'
            )}{' '}
            <span className="font-mono-num text-slate-700 font-semibold">
              {activeCount.toLocaleString('en-US')} {tx('active', 'সক্রিয়')}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap max-w-full rounded-lg border border-slate-200 p-0.5 bg-slate-50">
            <button
              type="button"
              onClick={() => setSubTab('terms')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                subTab === 'terms'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>
                {tx('Exam Terms', 'পরীক্ষার তালিকা')} ({exams.length.toLocaleString('en-US')})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('grading')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                subTab === 'grading'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Award className="w-3.5 h-3.5" />
              <span>
                {tx('Grading Scale', 'গ্রেডিং স্কেল')} (
                {gradingScale === 'cgpa4' ? 'CGPA 4.00' : 'GPA 5.00'})
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={onGoMarks}
            className="px-3.5 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg transition-colors whitespace-nowrap"
          >
            {tx('Go to Mark Input', 'নম্বর এন্ট্রিতে যান')}
          </button>
        </div>
      </div>

      {!canEdit && (
        <div className="px-4 py-3 rounded-xl border bg-amber-50 border-amber-200 text-amber-800 text-xs font-medium">
          {tx(
            'View-only access: Exam & grading configuration cannot be modified for your role.',
            'শুধুমাত্র দেখার অনুমতি: আপনার রোলের জন্য পরীক্ষা ও গ্রেডিং সেটআপ পরিবর্তন করা যাবে না।'
          )}
        </div>
      )}

      {subTab === 'terms' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Create / Edit Term Form */}
          {canEdit && (
            <form
              onSubmit={handleSaveTerm}
              className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 self-start"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">
                  {editingId
                    ? tx('Edit Exam Term', 'পরীক্ষা সম্পাদনা')
                    : tx('Create New Exam Term', 'নতুন পরীক্ষা তৈরি করুন')}
                </h2>
                {editingId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="text-xs text-slate-500 hover:text-slate-800 inline-flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    {tx('Cancel', 'বাতিল')}
                  </button>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {tx('Exam Title *', 'পরীক্ষার শিরোনাম *')}
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={tx('e.g. Annual Examination 2026', 'যেমন: বার্ষিক পরীক্ষা ২০২৬')}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#2563eb]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('Exam Type', 'পরীক্ষার ধরন')}
                  </label>
                  <select
                    value={examType}
                    onChange={(e) => setExamType(e.target.value as ExamType)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {EXAM_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('Academic Year', 'শিক্ষাবর্ষ')}
                  </label>
                  <select
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
                  >
                    {masterConfig.academicYears.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('Department / Wing', 'বিভাগ / শাখা')}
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
                    <option value="All">{tx('All Departments', 'সকল বিভাগ')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('Pass Evaluation Mode', 'পাস মূল্যায়ন পদ্ধতি')}
                  </label>
                  <select
                    value={passMode}
                    onChange={(e) => setPassMode(e.target.value as 'total' | 'component')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="total">{tx('Combined Total Marks', 'মোট নম্বরে পাস')}</option>
                    <option value="component">{tx('Written + MCQ Separate', 'লিখিত ও নৈর্ব্যক্তিক আলাদা')}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('Start Date', 'শুরুর তারিখ')}
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {tx('End Date', 'শেষ তারিখ')}
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="rounded border-slate-300 text-[#2563eb] focus:ring-[#2563eb]"
                />
                <span>
                  {tx(
                    'Active for mark entry & dashboard summary',
                    'নম্বর এন্ট্রি ও ড্যাশবোর্ডের জন্য সক্রিয় রাখুন'
                  )}
                </span>
              </label>

              <button
                type="submit"
                disabled={saving}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg transition-colors disabled:opacity-50"
              >
                {editingId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                <span>
                  {saving
                    ? tx('Saving...', 'সংরক্ষণ হচ্ছে...')
                    : editingId
                      ? tx('Update Exam Term', 'পরীক্ষা আপডেট করুন')
                      : tx('Add Exam Term', 'পরীক্ষা যোগ করুন')}
                </span>
              </button>
            </form>
          )}

          {/* Exam Terms List */}
          <div
            className={`${
              canEdit ? 'lg:col-span-8' : 'lg:col-span-12'
            } bg-white border border-slate-200 rounded-xl overflow-hidden`}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#2563eb]" />
                <h2 className="text-sm font-bold text-slate-900">
                  {tx('Configured Examinations', 'নির্ধারিত পরীক্ষাসমূহ')}
                </h2>
              </div>
              <span className="text-xs text-slate-500 font-mono-num">
                {exams.length.toLocaleString('en-US')} {tx('terms', 'টি পরীক্ষা')}
              </span>
            </div>

            {exams.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {tx(
                  'No exam terms configured yet. Add a Class Test, Half-Yearly, or Final exam to begin.',
                  'এখনো কোনো পরীক্ষা যোগ করা হয়নি। শুরু করতে ক্লাস টেস্ট, অর্ধবার্ষিক বা বার্ষিক পরীক্ষা যোগ করুন।'
                )}
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-100">
                  {exams.map((term) => (
                    <div key={term.id} className="p-4 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900">{term.title}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {term.examType} · <span className="font-mono-num">{term.academicYear}</span> · {term.department}
                          </div>
                        </div>
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() => handleToggleActive(term.id)}
                            disabled={saving}
                            className={`px-2 py-1 rounded-md text-[11px] font-semibold shrink-0 border ${
                              term.active
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-50 text-slate-500 border-slate-200'
                            }`}
                          >
                            {term.active ? tx('Active', 'সক্রিয়') : tx('Inactive', 'নিষ্ক্রিয়')}
                          </button>
                        ) : (
                          <span
                            className={`text-[11px] font-semibold shrink-0 ${
                              term.active ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            {term.active ? tx('Active', 'সক্রিয়') : tx('Inactive', 'নিষ্ক্রিয়')}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                        <span className="font-mono-num">
                          {term.startDate} → {term.endDate}
                        </span>
                        <span>
                          {term.passMode === 'component'
                            ? tx('CQ + MCQ Split', 'CQ + MCQ আলাদা')
                            : tx('Total Marks', 'মোট নম্বর')}
                        </span>
                      </div>
                      {canEdit && (
                        <div className="flex items-center justify-end gap-2 pt-1">
                          {confirmDeleteId === term.id ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleDeleteTerm(term.id)}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-semibold"
                              >
                                {tx('Confirm', 'নিশ্চিত')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-[11px]"
                              >
                                {tx('Cancel', 'বাতিল')}
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => startEdit(term)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:text-[#2563eb] text-[11px] font-medium"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>{tx('Edit', 'সম্পাদনা')}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(term.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-[11px] font-medium"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>{tx('Delete', 'মুছুন')}</span>
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-3 px-4">{tx('Exam Title', 'পরীক্ষার নাম')}</th>
                        <th className="py-3 px-3">{tx('Type', 'ধরন')}</th>
                        <th className="py-3 px-3">{tx('Year / Wing', 'সাল / বিভাগ')}</th>
                        <th className="py-3 px-3">{tx('Schedule', 'সময়সূচি')}</th>
                        <th className="py-3 px-3">{tx('Pass Rule', 'পাস নিয়ম')}</th>
                        <th className="py-3 px-3">{tx('Status', 'অবস্থা')}</th>
                        {canEdit && <th className="py-3 px-4 text-right">{tx('Actions', 'অ্যাকশন')}</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {exams.map((term) => (
                        <tr key={term.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-semibold text-slate-900">{term.title}</td>
                          <td className="py-3 px-3 text-slate-700">{term.examType}</td>
                          <td className="py-3 px-3 text-slate-600">
                            <span className="font-mono-num font-medium">{term.academicYear}</span> ·{' '}
                            {term.department}
                          </td>
                          <td className="py-3 px-3 font-mono-num text-slate-600 whitespace-nowrap">
                            {term.startDate} → {term.endDate}
                          </td>
                          <td className="py-3 px-3 text-slate-600">
                            {term.passMode === 'component'
                              ? tx('CQ + MCQ Split', 'CQ + MCQ আলাদা')
                              : tx('Total Marks', 'মোট নম্বর')}
                          </td>
                          <td className="py-3 px-3">
                            {canEdit ? (
                              <button
                                type="button"
                                onClick={() => handleToggleActive(term.id)}
                                disabled={saving}
                                className={`text-xs font-semibold underline-offset-2 hover:underline ${
                                  term.active ? 'text-emerald-700' : 'text-slate-400'
                                }`}
                              >
                                {term.active ? tx('Active', 'সক্রিয়') : tx('Inactive', 'নিষ্ক্রিয়')}
                              </button>
                            ) : (
                              <span
                                className={`font-semibold ${
                                  term.active ? 'text-emerald-700' : 'text-slate-400'
                                }`}
                              >
                                {term.active ? tx('Active', 'সক্রিয়') : tx('Inactive', 'নিষ্ক্রিয়')}
                              </span>
                            )}
                          </td>
                          {canEdit && (
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              {confirmDeleteId === term.id ? (
                                <span className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteTerm(term.id)}
                                    className="text-rose-700 font-semibold hover:underline"
                                  >
                                    {tx('Confirm', 'নিশ্চিত')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="text-slate-500 hover:text-slate-800"
                                  >
                                    {tx('Cancel', 'বাতিল')}
                                  </button>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => startEdit(term)}
                                    className="p-1 text-slate-500 hover:text-[#2563eb]"
                                    title={tx('Edit exam term', 'পরীক্ষা সম্পাদনা')}
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(term.id)}
                                    className="p-1 text-slate-400 hover:text-rose-600"
                                    title={tx('Delete exam term', 'পরীক্ষা মুছুন')}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </span>
                              )}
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
        /* Grading Scale Configuration */
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {tx('Institute Grading Scale & Grade Points', 'প্রতিষ্ঠানের গ্রেডিং স্কেল ও গ্রেড পয়েন্ট')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {tx(
                  'Choose NCTB / Madrasah / HSC 5.00 GPA scale or National University 4.00 CGPA scale.',
                  'স্কুল/মাদরাসা/এইচএসসি ৫.০০ GPA স্কেল অথবা স্নাতক ৪.০০ CGPA স্কেল নির্বাচন করুন।'
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => handleSwitchScale('gpa5')}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                  gradingScale === 'gpa5'
                    ? 'bg-[#2563eb] text-white border-[#2563eb]'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {tx('GPA 5.00 Scale (School / Madrasah / HSC)', 'GPA 5.00 স্কেল (স্কুল / মাদরাসা / HSC)')}
              </button>
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => handleSwitchScale('cgpa4')}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                  gradingScale === 'cgpa4'
                    ? 'bg-[#2563eb] text-white border-[#2563eb]'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {tx('CGPA 4.00 Scale (Degree / Honours / Masters)', 'CGPA 4.00 স্কেল (ডিগ্রি / অনার্স)')}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-w-2xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">{tx('Letter Grade', 'লেটার গ্রেড')}</th>
                  <th className="py-2.5 px-4">{tx('Minimum Percentage (%)', 'ন্যূনতম শতকরা নম্বর (%)')}</th>
                  <th className="py-2.5 px-4">{tx('Grade Point', 'গ্রেড পয়েন্ট')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {gradeRules.map((rule, idx) => (
                  <tr key={`${rule.grade}-${idx}`}>
                    <td className="py-2 px-3 sm:px-4">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={rule.grade}
                        onChange={(e) => handleRuleChange(idx, 'grade', e.target.value)}
                        className="w-20 sm:w-24 px-2.5 py-1.5 text-xs font-semibold border border-slate-300 rounded-md bg-white disabled:bg-slate-50"
                      />
                    </td>
                    <td className="py-2 px-3 sm:px-4">
                      <input
                        type="text" inputMode="decimal" data-en-num="dec" lang="en"
                        min={0}
                        max={100}
                        disabled={!canEdit}
                        value={rule.minPct}
                        onChange={(e) => handleRuleChange(idx, 'minPct', e.target.value)}
                        className="w-20 sm:w-28 px-2.5 py-1.5 text-xs font-mono-num border border-slate-300 rounded-md bg-white disabled:bg-slate-50"
                      />
                    </td>
                    <td className="py-2 px-3 sm:px-4">
                      <input
                        type="text" inputMode="decimal" data-en-num="dec" lang="en"
                        min={0}
                        max={5}
                        step="0.05"
                        disabled={!canEdit}
                        value={rule.point}
                        onChange={(e) => handleRuleChange(idx, 'point', e.target.value)}
                        className="w-20 sm:w-28 px-2.5 py-1.5 text-xs font-mono-num border border-slate-300 rounded-md bg-white disabled:bg-slate-50"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {canEdit && (
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  persistSetup(
                    exams,
                    gradingScale,
                    gradeRules,
                    tx(
                      `Saved ${gradingScale === 'cgpa4' ? 'CGPA 4.00' : 'GPA 5.00'} grading rules.`,
                      `${gradingScale === 'cgpa4' ? 'CGPA 4.00' : 'GPA 5.00'} গ্রেডিং নিয়ম সংরক্ষণ করা হয়েছে।`
                    )
                  )
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg transition-colors disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? tx('Saving...', 'সংরক্ষণ হচ্ছে...') : tx('Save Grading Rules', 'গ্রেডিং নিয়ম সংরক্ষণ')}</span>
              </button>

              <button
                type="button"
                onClick={() => handleSwitchScale(gradingScale)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{tx('Reset to Board Preset', 'বোর্ড প্রিসেটে রিসেট করুন')}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
