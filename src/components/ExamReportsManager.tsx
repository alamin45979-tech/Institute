import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Printer,
  Search,
  X,
} from 'lucide-react';
import { getExamResult, makeResultId, togglePublishExamResult } from '../services/examService';
import { useLanguage } from '../lib/i18n';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  ExamResultDoc,
  ExamSetupPayload,
  ExamStudentTabulationRow,
  Institute,
} from '../types/portal';

interface ExamReportsManagerProps {
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig: ClassMappingsPayload | null;
  examSetup: ExamSetupPayload;
  onGoMarks: () => void;
  examTypeFilter?: 'Class Test' | 'semester' | 'all';
  defaultFocus?: 'tabulation' | 'marksheet';
}

export const ExamReportsManager: React.FC<ExamReportsManagerProps> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  examSetup,
  onGoMarks,
  examTypeFilter = 'all',
  defaultFocus = 'tabulation',
}) => {
  const { tx } = useLanguage();
  const [reportView, setReportView] = useState<'tabulation' | 'marksheet'>(defaultFocus);

  useEffect(() => {
    setReportView(defaultFocus);
  }, [defaultFocus]);
  const examOptions = useMemo(() => {
    const pool = examSetup.exams;
    if (examTypeFilter === 'Class Test') {
      const filtered = pool.filter((e) => e.examType === 'Class Test');
      return filtered.length > 0 ? filtered : pool;
    }
    if (examTypeFilter === 'semester') {
      const filtered = pool.filter((e) => e.examType !== 'Class Test');
      return filtered.length > 0 ? filtered : pool;
    }
    return pool;
  }, [examSetup.exams, examTypeFilter]);

  const [selectedExamId, setSelectedExamId] = useState<string>(examOptions[0]?.id || '');

  useEffect(() => {
    if (examOptions.length > 0 && !examOptions.some((e) => e.id === selectedExamId)) {
      setSelectedExamId(examOptions[0].id);
    }
  }, [examOptions, selectedExamId]);

  const selectedExam = useMemo(
    () => examOptions.find((e) => e.id === selectedExamId) || examOptions[0] || null,
    [examOptions, selectedExamId]
  );

  const [department, setDepartment] = useState<string>(
    selectedExam && selectedExam.department !== 'All'
      ? selectedExam.department
      : masterConfig.departments[0] || 'School'
  );
  const [className, setClassName] = useState<string>(masterConfig.classes[0] || 'Six');
  const [shift, setShift] = useState<string>(masterConfig.shifts[0] || 'Day');
  const [section, setSection] = useState<string>(masterConfig.sections[0] || 'A');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (selectedExam && selectedExam.department !== 'All') {
      setDepartment(selectedExam.department);
    }
  }, [selectedExam]);

  const classOptions = useMemo(() => {
    const mapped = (mappingsConfig?.rows || [])
      .filter((r) => r.active && r.department === department)
      .map((r) => r.className);
    const unique = Array.from(new Set(mapped));
    return unique.length > 0 ? unique : masterConfig.classes;
  }, [mappingsConfig, department, masterConfig.classes]);

  useEffect(() => {
    if (classOptions.length > 0 && !classOptions.includes(className)) {
      setClassName(classOptions[0]);
    }
  }, [classOptions, className]);

  const [resultDoc, setResultDoc] = useState<ExamResultDoc | null>(null);
  const [loading, setLoading] = useState(false);
  const [updatingPublish, setUpdatingPublish] = useState(false);
  const [selectedStudentRow, setSelectedStudentRow] = useState<ExamStudentTabulationRow | null>(
    null
  );
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!selectedExam) {
      setResultDoc(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setFeedback(null);

    const resultId = makeResultId(selectedExam.id, className, shift, section);
    getExamResult(institute.id, resultId)
      .then((res) => {
        if (!cancelled) {
          setResultDoc(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            text:
              err instanceof Error
                ? err.message
                : tx('Unable to load processed result.', 'প্রসেস করা ফলাফল লোড করা যায়নি।'),
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [institute.id, selectedExam, className, shift, section, tx]);

  const filteredRows = useMemo(() => {
    if (!resultDoc) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return resultDoc.rows;
    return resultDoc.rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.studentCode.toLowerCase().includes(q) ||
        r.roll.toLowerCase().includes(q)
    );
  }, [resultDoc, searchQuery]);

  const handleTogglePublish = async () => {
    if (!canEdit || !resultDoc) return;
    setUpdatingPublish(true);
    setFeedback(null);
    try {
      const nextPublished = !resultDoc.published;
      await togglePublishExamResult(institute.id, currentUid, resultDoc.resultId, nextPublished);
      setResultDoc({ ...resultDoc, published: nextPublished });
      setFeedback({
        type: 'success',
        text: nextPublished
          ? tx('Result status marked as Published.', 'ফলাফল প্রকাশিত (Published) হিসেবে চিহ্নিত হয়েছে।')
          : tx('Result reverted to Draft / Unpublished.', 'ফলাফল ড্রাফট অবস্থায় ফেরানো হয়েছে।'),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Unable to update publish state.', 'প্রকাশের অবস্থা পরিবর্তন করা যায়নি।'),
      });
    } finally {
      setUpdatingPublish(false);
    }
  };

  const exportTabulationCsv = () => {
    if (!resultDoc) return;
    const subjectHeaders = resultDoc.subjectColumns.map(
      (c) => `${c.subjectCode} ${c.subjectName} (${c.fullMarks})`
    );
    const headers = [
      'Roll',
      'Student ID',
      'Student Name',
      'Group',
      ...subjectHeaders,
      'Total Obtained',
      'Full Marks',
      resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA',
      'Grade',
      'Merit Position',
      'Status',
    ];

    const csvRows = resultDoc.rows.map((r) => {
      const subjValues = resultDoc.subjectColumns.map((col) => {
        const sub = r.subjects[col.subjectId];
        if (!sub) return '-';
        if (sub.absent) return 'AB (0)';
        return `${sub.total} (${sub.grade})`;
      });
      return [
        r.roll,
        r.studentCode,
        r.name,
        r.group,
        ...subjValues,
        String(r.totalObtained),
        String(r.totalFull),
        r.gpa.toFixed(2),
        r.letterGrade,
        r.meritPosition > 0 ? String(r.meritPosition) : '-',
        r.passed ? 'Passed' : 'Failed',
      ]
        .map((v) => `"${v.replace(/"/g, '""')}"`)
        .join(',');
    });

    const csv = [headers.join(','), ...csvRows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${institute.code}_tabulation_${className}_${section}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const scaleLabel = resultDoc?.gradingScale === 'cgpa4' ? 'CGPA (4.00)' : 'GPA (5.00)';

  return (
    <div className="space-y-5">
      {/* Main Tabulation View (Hidden in print if individual transcript modal is open) */}
      <div className={selectedStudentRow ? 'print:hidden space-y-5' : 'space-y-5'}>
        {feedback && (
          <div
            className={`ip-anim-toast print:hidden px-4 py-3 rounded-xl border text-xs flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Header */}
        <div className="print:hidden bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-bold text-slate-900">
              {reportView === 'marksheet'
                ? tx('Student Marksheets & Transcripts', 'শিক্ষার্থীর মার্কশীট ও ট্রান্সক্রিপ্ট')
                : tx('Tabulation Sheet & Marksheets', 'ট্যাবুলেশন শিট ও মার্কশীট')}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {tx(
                'Review processed class-section tabulation, export CSV, publish results, and print student transcripts.',
                'প্রসেস করা শ্রেণি-শাখার ফলাফল দেখুন, CSV ডাউনলোড করুন, প্রকাশ করুন এবং শিক্ষার্থীর মার্কশীট প্রিন্ট করুন।'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex flex-wrap max-w-full rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              <button
                type="button"
                onClick={() => setReportView('tabulation')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  reportView === 'tabulation'
                    ? 'bg-white text-[#2563eb] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tx('Tabulation Sheet', 'ট্যাবুলেশন শিট')}
              </button>
              <button
                type="button"
                onClick={() => setReportView('marksheet')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  reportView === 'marksheet'
                    ? 'bg-white text-[#2563eb] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tx('Student Marksheets', 'শিক্ষার্থী মার্কশীট')}
              </button>
            </div>
            {resultDoc && (
              <>
                <button
                  type="button"
                  onClick={exportTabulationCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{tx('Export CSV', 'CSV ডাউনলোড')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{tx('Print Tabulation', 'ট্যাবুলেশন প্রিন্ট')}</span>
                </button>
                {canEdit && (
                  <button
                    type="button"
                    disabled={updatingPublish}
                    onClick={handleTogglePublish}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors disabled:opacity-50 ${
                      resultDoc.published
                        ? 'bg-slate-900 text-white hover:bg-slate-800'
                        : 'bg-[#2563eb] text-white hover:bg-[#1d4ed8]'
                    }`}
                  >
                    {resultDoc.published ? (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>{tx('Published (Click to Unpublish)', 'প্রকাশিত (আনপাবলিশ করুন)')}</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>{tx('Publish Result', 'ফলাফল প্রকাশ করুন')}</span>
                      </>
                    )}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Filter Controls */}
        <div className="print:hidden bg-white border border-slate-200 rounded-xl p-4 sm:p-5 grid grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="col-span-2 lg:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Examination Term', 'পরীক্ষার নাম')}
            </label>
            <select
              value={selectedExam?.id || ''}
              onChange={(e) => setSelectedExamId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white font-medium"
            >
              {examOptions.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title} ({ex.academicYear})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Department / Wing', 'বিভাগ / উইং')}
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
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {tx('Class', 'শ্রেণি')}
            </label>
            <select
              value={className}
              onChange={(e) => setClassName(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            >
              {classOptions.map((c) => (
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
        </div>

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
            {tx('Loading processed tabulation sheet...', 'প্রসেস করা ফলাফল লোড হচ্ছে...')}
          </div>
        ) : !resultDoc ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
            <FileSpreadsheet className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="text-sm font-bold text-slate-900">
              {tx('No Processed Result Yet', 'এখনো কোনো ফলাফল প্রসেস করা হয়নি')}
            </h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {tx('Subject marks for', 'এই পরীক্ষার জন্য')}{' '}
              <strong>
                {department} · {className} · {shift} · {tx('Section', 'শাখা')} {section}
              </strong>{' '}
              {tx(
                'have not been aggregated for this exam yet.',
                'এর বিষয়ভিত্তিক নম্বর এখনো একত্রিত (Process) করা হয়নি।'
              )}
            </p>
            <button
              type="button"
              onClick={onGoMarks}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
            >
              {tx('Go to Mark Input & Process', 'নম্বর এন্ট্রি ও প্রসেস-এ যান')}
            </button>
          </div>
        ) : (
          <>
            {/* Print-Only Header */}
            <div className="hidden print:block text-center pb-4 border-b border-slate-300 mb-4">
              <div className="text-lg font-bold text-slate-900">{institute.name}</div>
              <div className="text-xs text-slate-600">{institute.address}</div>
              <div className="text-sm font-bold text-slate-900 mt-2">
                {tx('Tabulation Sheet', 'ট্যাবুলেশন শিট')} — {resultDoc.examTitle}
              </div>
              <div className="text-xs text-slate-600 mt-0.5">
                {resultDoc.department} · {tx('Class', 'শ্রেণি')} {resultDoc.className} · {resultDoc.shift} ·{' '}
                {tx('Section', 'শাখা')} {resultDoc.section} · {resultDoc.academicYear}
              </div>
            </div>

            {/* Summary KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  {tx('Appeared', 'অংশগ্রহণকারী')}
                </div>
                <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
                  {resultDoc.summary.totalAppeared.toLocaleString('en-US')}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  {tx('Passed', 'উত্তীর্ণ')}
                </div>
                <div className="text-xl font-bold text-emerald-700 mt-1 tabular-nums">
                  {resultDoc.summary.passedCount.toLocaleString('en-US')}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  {tx('Failed', 'অনুত্তীর্ণ')}
                </div>
                <div className="text-xl font-bold text-rose-700 mt-1 tabular-nums">
                  {resultDoc.summary.failedCount.toLocaleString('en-US')}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  {tx('Pass Rate', 'পাসের হার')}
                </div>
                <div className="text-xl font-bold text-[#2563eb] mt-1 tabular-nums">
                  {resultDoc.summary.passRate}%
                </div>
              </div>
              <div className="col-span-2 sm:col-span-1 bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-[11px] font-medium text-slate-500">
                  {tx('Highest Total', 'সর্বোচ্চ নম্বর')}
                </div>
                <div className="text-xl font-bold text-[#1e3a8a] mt-1 tabular-nums">
                  {resultDoc.summary.highestTotal.toLocaleString('en-US')}
                </div>
              </div>
            </div>

            {reportView === 'marksheet' ? (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="print:hidden px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs">
                    <FileText className="w-4 h-4 text-[#2563eb]" />
                    <span className="font-bold text-slate-900">
                      {tx('Individual Student Marksheets', 'শিক্ষার্থীভিত্তিক মার্কশীট তালিকা')}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-600">{resultDoc.examTitle}</span>
                    <span className="text-slate-400">·</span>
                    <span
                      className={`font-semibold ${
                        resultDoc.published ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {resultDoc.published ? tx('Published', 'প্রকাশিত') : tx('Draft', 'ড্রাফট')}
                    </span>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={tx('Search roll, ID, or name...', 'রোল, আইডি বা নাম খুঁজুন...')}
                      className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#2563eb]"
                    />
                  </div>
                </div>

                <div className="md:hidden print:hidden divide-y divide-slate-100">
                  {filteredRows.map((row) => (
                    <div key={row.studentId} className="p-4 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-slate-100 font-mono-num font-bold text-slate-800">
                              #{row.roll}
                            </span>
                            <span className="font-semibold text-slate-900 truncate">{row.name}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono-num mt-1">
                            {row.studentCode} · {row.group}
                          </div>
                        </div>
                        <span
                          className={`text-xs font-semibold shrink-0 ${
                            row.passed ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {row.passed ? tx('Pass', 'পাস') : tx('Fail', 'ফেল')}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-[11px] bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                        <div>
                          <div className="text-slate-500">{tx('Obtained', 'প্রাপ্ত')}</div>
                          <div className="font-mono-num font-bold text-slate-900">
                            {row.totalObtained.toLocaleString('en-US')} / {row.totalFull.toLocaleString('en-US')}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">{resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA'}</div>
                          <div className="font-mono-num font-bold text-[#1e3a8a]">
                            {row.gpa.toFixed(2)} ({row.letterGrade})
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">{tx('Merit Rank', 'মেধাক্রম')}</div>
                          <div className="font-mono-num font-semibold text-slate-700">
                            {row.meritPosition > 0 ? `#${row.meritPosition}` : '—'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedStudentRow(row)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>{tx('View & Print Marksheet', 'মার্কশীট দেখুন ও প্রিন্ট')}</span>
                      </button>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block print:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2.5 px-4">{tx('Roll', 'রোল')}</th>
                        <th className="py-2.5 px-3">{tx('Student', 'শিক্ষার্থী')}</th>
                        <th className="py-2.5 px-3 text-right">{tx('Total Obtained', 'প্রাপ্ত মোট')}</th>
                        <th className="py-2.5 px-3 text-right">
                          {resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA'}
                        </th>
                        <th className="py-2.5 px-3 text-center">{tx('Grade', 'গ্রেড')}</th>
                        <th className="py-2.5 px-3 text-center">{tx('Merit Rank', 'মেধাক্রম')}</th>
                        <th className="py-2.5 px-3 text-center">{tx('Result', 'ফলাফল')}</th>
                        <th className="print:hidden py-2.5 px-4 text-right">
                          {tx('Marksheet', 'মার্কশীট')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRows.map((row) => (
                        <tr key={row.studentId} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-mono-num font-bold text-slate-900">
                            {row.roll}
                          </td>
                          <td className="py-2.5 px-3 min-w-[180px]">
                            <div className="font-semibold text-slate-900">{row.name}</div>
                            <div className="text-[11px] text-slate-500 font-mono-num">
                              {row.studentCode} · {row.group}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num font-bold text-slate-900">
                            {row.totalObtained.toLocaleString('en-US')} /{' '}
                            {row.totalFull.toLocaleString('en-US')}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num font-bold text-[#1e3a8a]">
                            {row.gpa.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3 text-center font-bold text-slate-900">
                            {row.letterGrade}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono-num font-semibold text-slate-700">
                            {row.meritPosition > 0 ? `#${row.meritPosition}` : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <span
                              className={`font-semibold ${
                                row.passed ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {row.passed ? tx('Pass', 'পাস') : tx('Fail', 'ফেল')}
                            </span>
                          </td>
                          <td className="print:hidden py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedStudentRow(row)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg whitespace-nowrap"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>{tx('View & Print Marksheet', 'মার্কশীট দেখুন ও প্রিন্ট')}</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              /* Tabulation Table */
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="print:hidden px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs">
                    <Award className="w-4 h-4 text-[#2563eb]" />
                    <span className="font-bold text-slate-900">{resultDoc.examTitle}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-600">{scaleLabel}</span>
                    <span className="text-slate-400">·</span>
                    <span
                      className={`font-semibold ${
                        resultDoc.published ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {resultDoc.published ? tx('Published', 'প্রকাশিত') : tx('Draft', 'ড্রাফট')}
                    </span>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={tx('Search roll, ID, or name...', 'রোল, আইডি বা নাম খুঁজুন...')}
                      className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#2563eb]"
                    />
                  </div>
                </div>

                <div className="md:hidden print:hidden divide-y divide-slate-100">
                  {filteredRows.map((row) => (
                    <div key={row.studentId} className="p-4 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded bg-slate-100 font-mono-num font-bold text-slate-800">
                              #{row.roll}
                            </span>
                            <span className="font-semibold text-slate-900 truncate">{row.name}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono-num mt-1">
                            {row.studentCode} · {row.group}
                          </div>
                        </div>
                        <span
                          className={`font-semibold shrink-0 ${
                            row.passed ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {row.passed ? tx('Pass', 'পাস') : tx('Fail', 'ফেল')}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {resultDoc.subjectColumns.map((col) => {
                          const sub = row.subjects[col.subjectId];
                          if (!sub) return null;
                          return (
                            <span
                              key={col.subjectId}
                              className={`px-2 py-1 rounded border text-[11px] font-mono-num ${
                                sub.absent || !sub.passed
                                  ? 'bg-rose-50 border-rose-200 text-rose-700 font-semibold'
                                  : 'bg-slate-50 border-slate-200 text-slate-700'
                              }`}
                            >
                              {col.subjectCode}: {sub.absent ? 'AB' : `${sub.total} (${sub.grade})`}
                            </span>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-num">
                          <span>
                            {tx('Total', 'মোট')}: <strong>{row.totalObtained.toLocaleString('en-US')}</strong>
                          </span>
                          <span>
                            {resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA'}:{' '}
                            <strong className="text-[#1e3a8a]">
                              {row.gpa.toFixed(2)} ({row.letterGrade})
                            </strong>
                          </span>
                          {row.meritPosition > 0 && <span>#{row.meritPosition}</span>}
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedStudentRow(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-[#2563eb] font-semibold whitespace-nowrap shrink-0"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>{tx('Marksheet', 'মার্কশীট')}</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block print:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2.5 px-3">{tx('Roll', 'রোল')}</th>
                        <th className="py-2.5 px-3">{tx('Student', 'শিক্ষার্থী')}</th>
                        {resultDoc.subjectColumns.map((col) => (
                          <th key={col.subjectId} className="py-2.5 px-3 text-center whitespace-nowrap">
                            <div>{col.subjectCode}</div>
                            <div className="text-[10px] font-normal text-slate-500 max-w-[96px] truncate mx-auto">
                              {col.subjectName}
                            </div>
                          </th>
                        ))}
                        <th className="py-2.5 px-3 text-right">{tx('Total', 'মোট')}</th>
                        <th className="py-2.5 px-3 text-right">
                          {resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA'}
                        </th>
                        <th className="py-2.5 px-3 text-center">{tx('Grade', 'গ্রেড')}</th>
                        <th className="py-2.5 px-3 text-center">{tx('Merit', 'মেধাক্রম')}</th>
                        <th className="py-2.5 px-3 text-center">{tx('Result', 'ফলাফল')}</th>
                        <th className="print:hidden py-2.5 px-3 text-right">
                          {tx('Transcript', 'মার্কশীট')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRows.map((row) => (
                        <tr key={row.studentId} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-mono-num font-bold text-slate-900">
                            {row.roll}
                          </td>
                          <td className="py-2.5 px-3 min-w-[160px]">
                            <div className="font-semibold text-slate-900">{row.name}</div>
                            <div className="text-[11px] text-slate-500 font-mono-num">
                              {row.studentCode} · {row.group}
                            </div>
                          </td>
                          {resultDoc.subjectColumns.map((col) => {
                            const sub = row.subjects[col.subjectId];
                            return (
                              <td
                                key={col.subjectId}
                                className="py-2.5 px-3 text-center font-mono-num whitespace-nowrap"
                              >
                                {!sub ? (
                                  <span className="text-slate-300">—</span>
                                ) : sub.absent ? (
                                  <span className="text-rose-700 font-semibold">AB</span>
                                ) : (
                                  <span
                                    className={
                                      sub.passed ? 'text-slate-800' : 'text-rose-700 font-semibold'
                                    }
                                  >
                                    {sub.total}{' '}
                                    <span className="text-[10px] text-slate-500">({sub.grade})</span>
                                    {sub.graceApplied ? (
                                      <span className="text-[9px] text-indigo-600 font-semibold ml-0.5">
                                        +{sub.graceApplied}G
                                      </span>
                                    ) : null}
                                  </span>
                                )}
                              </td>
                            );
                          })}
                          <td className="py-2.5 px-3 text-right font-mono-num font-bold text-slate-900">
                            {row.totalObtained.toLocaleString('en-US')}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num font-bold text-[#1e3a8a]">
                            {row.gpa.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3 text-center font-bold text-slate-900">
                            {row.letterGrade}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono-num font-semibold text-slate-700">
                            {row.meritPosition > 0 ? `#${row.meritPosition}` : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <span
                              className={`font-semibold ${
                                row.passed ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {row.passed ? tx('Pass', 'পাস') : tx('Fail', 'ফেল')}
                            </span>
                          </td>
                          <td className="print:hidden py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedStudentRow(row)}
                              className="inline-flex items-center gap-1 text-[#2563eb] hover:underline font-semibold whitespace-nowrap"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>{tx('Marksheet', 'মার্কশীট')}</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Printable Individual Academic Transcript / Marksheet Modal */}
      {selectedStudentRow && resultDoc && (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/50 print:static print:bg-white flex items-center justify-center p-2 sm:p-4 print:p-0">
          <div className="ip-anim-modal bg-white border border-slate-200 print:border-slate-300 rounded-2xl print:rounded-none max-w-3xl w-full shadow-lg print:shadow-none max-h-[90dvh] overflow-y-auto print:max-h-none print:overflow-visible my-auto">
            <div className="print:hidden sticky top-0 z-10 bg-white px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="text-sm font-bold text-slate-900">
                {tx('Academic Transcript / Marksheet', 'একাডেমিক ট্রান্সক্রিপ্ট / মার্কশীট')}
              </div>
              <button
                type="button"
                onClick={() => setSelectedStudentRow(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-8 space-y-5 text-xs">
              <div className="text-center border-b border-slate-200 pb-4">
                <div className="text-lg font-bold text-slate-900">{institute.name}</div>
                <div className="text-slate-500 mt-0.5">
                  {institute.address} {institute.code ? `· EIIN / Code: ${institute.code}` : ''}
                </div>
                <div className="text-sm font-bold text-[#2563eb] mt-2 uppercase tracking-wide">
                  {tx('Academic Transcript', 'একাডেমিক ট্রান্সক্রিপ্ট')} — {resultDoc.examTitle}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                <div>
                  <div className="text-[10px] text-slate-500">{tx('Student Name', 'শিক্ষার্থীর নাম')}</div>
                  <div className="font-bold text-slate-900 mt-0.5">{selectedStudentRow.name}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">{tx('Roll & Student ID', 'রোল ও আইডি')}</div>
                  <div className="font-mono-num font-bold text-slate-900 mt-0.5">
                    {selectedStudentRow.roll} · {selectedStudentRow.studentCode}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">{tx('Class / Wing', 'শ্রেণি / বিভাগ')}</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {resultDoc.department} · {resultDoc.className} ({resultDoc.section})
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">{tx('Group / Shift / Year', 'গ্রুপ / শিফট / বছর')}</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {selectedStudentRow.group} · {resultDoc.shift} · {resultDoc.academicYear}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto print:overflow-visible">
                <table className="w-full border border-slate-200 border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-semibold">
                      <th className="py-2 px-3 text-left">{tx('Code', 'কোড')}</th>
                      <th className="py-2 px-3 text-left">{tx('Subject Name', 'বিষয়ের নাম')}</th>
                      <th className="py-2 px-3 text-right">{tx('Full', 'পূর্ণমান')}</th>
                      <th className="py-2 px-3 text-right">{tx('Written', 'লিখিত')}</th>
                      <th className="py-2 px-3 text-right">{tx('MCQ', 'নৈর্ব্যক্তিক')}</th>
                      <th className="py-2 px-3 text-right">{tx('Practical', 'ব্যবহারিক')}</th>
                      <th className="py-2 px-3 text-right">{tx('CT', 'সিটি')}</th>
                      <th className="py-2 px-3 text-right">{tx('Total', 'মোট')}</th>
                      <th className="py-2 px-3 text-center">{tx('Grade', 'গ্রেড')}</th>
                      <th className="py-2 px-3 text-right">GP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {resultDoc.subjectColumns.map((col) => {
                      const sub = selectedStudentRow.subjects[col.subjectId];
                      if (!sub) return null;
                      return (
                        <tr key={col.subjectId}>
                          <td className="py-2 px-3 font-mono-num text-slate-600">{col.subjectCode}</td>
                          <td className="py-2 px-3 font-medium text-slate-900">
                            {col.subjectName}
                            {(sub.fourthSubject || col.subjectType === 'Optional (4th)') && (
                              <span className="text-[10px] text-slate-500 ml-1.5">
                                ({tx('4th Subject', '৪র্থ বিষয়')})
                              </span>
                            )}
                            {sub.graceApplied ? (
                              <span className="text-[10px] text-indigo-700 font-semibold ml-1.5">
                                (+{sub.graceApplied} {tx('Grace', 'গ্রেস')})
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num text-slate-600">
                            {sub.fullMarks || col.fullMarks}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num">
                            {sub.absent ? 'AB' : sub.written}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num">
                            {sub.absent ? 'AB' : sub.mcq}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num">
                            {sub.absent ? 'AB' : sub.practical}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num text-slate-700">
                            {sub.absent ? '—' : sub.ctMark !== undefined ? sub.ctMark : '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num font-bold text-slate-900">
                            {sub.total}
                          </td>
                          <td
                            className={`py-2 px-3 text-center font-bold ${
                              sub.passed ? 'text-slate-900' : 'text-rose-700'
                            }`}
                          >
                            {sub.grade}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num font-semibold">
                            {sub.gpa.toFixed(2)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div className="p-3 border border-slate-200 rounded-lg">
                  <div className="text-[10px] text-slate-500">
                    {tx('Total Marks Obtained', 'মোট প্রাপ্ত নম্বর')}
                  </div>
                  <div className="text-sm font-bold font-mono-num text-slate-900 mt-0.5">
                    {selectedStudentRow.totalObtained.toLocaleString('en-US')} /{' '}
                    {selectedStudentRow.totalFull.toLocaleString('en-US')}
                  </div>
                </div>
                <div className="p-3 border border-slate-200 rounded-lg">
                  <div className="text-[10px] text-slate-500">
                    {resultDoc.gradingScale === 'cgpa4'
                      ? tx('Final CGPA', 'চূড়ান্ত CGPA')
                      : tx('Final GPA', 'চূড়ান্ত GPA')}
                  </div>
                  <div className="text-sm font-bold font-mono-num text-[#1e3a8a] mt-0.5">
                    {selectedStudentRow.gpa.toFixed(2)}
                  </div>
                </div>
                <div className="p-3 border border-slate-200 rounded-lg">
                  <div className="text-[10px] text-slate-500">{tx('Overall Grade', 'সামগ্রিক গ্রেড')}</div>
                  <div className="text-sm font-bold text-slate-900 mt-0.5">
                    {selectedStudentRow.letterGrade}
                  </div>
                </div>
                <div className="p-3 border border-slate-200 rounded-lg">
                  <div className="text-[10px] text-slate-500">{tx('Merit & Status', 'মেধাক্রম ও ফলাফল')}</div>
                  <div
                    className={`text-sm font-bold mt-0.5 ${
                      selectedStudentRow.passed ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {selectedStudentRow.passed
                      ? `${tx('Passed', 'উত্তীর্ণ')} (${tx('Rank', 'মেধাক্রম')} #${selectedStudentRow.meritPosition})`
                      : tx('Failed', 'অনুত্তীর্ণ')}
                  </div>
                </div>
              </div>

              {(selectedStudentRow.attendanceScore !== undefined ||
                selectedStudentRow.cocurricularScore !== undefined ||
                selectedStudentRow.presentDays !== undefined) && (
                <div className="flex flex-wrap gap-3 text-[11px] bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 text-slate-700">
                  {selectedStudentRow.presentDays !== undefined && (
                    <span>
                      <strong>{tx('Attendance Days', 'উপস্থিতি')}:</strong>{' '}
                      {selectedStudentRow.presentDays}
                      {selectedStudentRow.workingDays ? ` / ${selectedStudentRow.workingDays}` : ''}
                    </span>
                  )}
                  {selectedStudentRow.attendanceScore !== undefined && (
                    <span>
                      <strong>{tx('Attendance Mark', 'উপস্থিতি নম্বর')}:</strong>{' '}
                      {selectedStudentRow.attendanceScore}
                    </span>
                  )}
                  {selectedStudentRow.cocurricularScore !== undefined && (
                    <span>
                      <strong>{tx('Co-Curricular', 'সহ-শিক্ষা কার্যক্রম')}:</strong>{' '}
                      {selectedStudentRow.cocurricularScore}
                    </span>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-6 pt-8 sm:pt-10 text-center text-[11px] text-slate-600">
                <div className="border-t border-slate-300 pt-2">{tx('Class Teacher', 'শ্রেণি শিক্ষক')}</div>
                <div className="border-t border-slate-300 pt-2">
                  {tx('Controller of Examinations', 'পরীক্ষা নিয়ন্ত্রক')}
                </div>
                <div className="border-t border-slate-300 pt-2">
                  {tx('Principal / Head of Institute', 'অধ্যক্ষ / প্রতিষ্ঠান প্রধান')}
                </div>
              </div>

              <div className="print:hidden flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setSelectedStudentRow(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  {tx('Close', 'বন্ধ করুন')}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{tx('Print Marksheet', 'মার্কশীট প্রিন্ট করুন')}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
