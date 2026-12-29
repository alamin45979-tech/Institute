import React, { useMemo } from 'react';
import { Award, CheckCircle2, ShieldCheck, XCircle } from 'lucide-react';
import type {
  ExamResultDoc,
  ExamStudentTabulationRow,
  GradeRuleItem,
  Institute,
  StudentRecord,
} from '../types/portal';
import { useLanguage } from '../lib/i18n';

export type TranscriptTemplate = 'classic' | 'modern';

export interface TranscriptDisplayOptions {
  template: TranscriptTemplate;
  showGradeScale: boolean;
  showHighest: boolean;
  showChart: boolean;
  showWatermark: boolean;
  showPhoto: boolean;
  showVerification: boolean;
  showPromotion: boolean;
  customRemark: string;
}

export interface AcademicTranscriptSheetProps {
  institute: Institute;
  resultDoc: ExamResultDoc;
  row: ExamStudentTabulationRow;
  student?: StudentRecord | null;
  gradeRules?: GradeRuleItem[];
  classOrder?: string[];
  options: TranscriptDisplayOptions;
  sheetRef?: React.Ref<HTMLDivElement>;
}

const DEFAULT_GPA5_RULES: GradeRuleItem[] = [
  { minPct: 80, grade: 'A+', point: 5.0 },
  { minPct: 70, grade: 'A', point: 4.0 },
  { minPct: 60, grade: 'A-', point: 3.5 },
  { minPct: 50, grade: 'B', point: 3.0 },
  { minPct: 40, grade: 'C', point: 2.0 },
  { minPct: 33, grade: 'D', point: 1.0 },
  { minPct: 0, grade: 'F', point: 0.0 },
];

const DEFAULT_CGPA4_RULES: GradeRuleItem[] = [
  { minPct: 80, grade: 'A+', point: 4.0 },
  { minPct: 75, grade: 'A', point: 3.75 },
  { minPct: 70, grade: 'A-', point: 3.5 },
  { minPct: 65, grade: 'B+', point: 3.25 },
  { minPct: 60, grade: 'B', point: 3.0 },
  { minPct: 55, grade: 'B-', point: 2.75 },
  { minPct: 50, grade: 'C+', point: 2.5 },
  { minPct: 45, grade: 'C', point: 2.25 },
  { minPct: 40, grade: 'D', point: 2.0 },
  { minPct: 0, grade: 'F', point: 0.0 },
];

function computeVerificationCode(seed: string): string {
  let h1 = 0xdeadbeef ^ seed.length;
  let h2 = 0x41c6ce57 ^ seed.length;
  for (let i = 0; i < seed.length; i += 1) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const raw =
    (h1 >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(0, 6) +
    (h2 >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(0, 6);
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

function formatDateReadable(date: Date): string {
  return date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getOrdinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

export function buildAutoRemark(
  row: ExamStudentTabulationRow,
  failedNames: string[],
  absentNames: string[],
  isBn: boolean
): string {
  if (!row.passed) {
    if (absentNames.length > 0 && failedNames.length === 0) {
      return isBn
        ? `অনুপস্থিত বিষয় (${absentNames.join(', ')}) এর জন্য বিশেষ প্রস্তুতি ও নিয়মিত উপস্থিতি প্রয়োজন।`
        : `Special attention and regular attendance required due to absence in ${absentNames.join(', ')}.`;
    }
    if (failedNames.length === 1) {
      return isBn
        ? `${failedNames[0]} বিষয়ে অতিরিক্ত মনোযোগ ও নিয়মিত অনুশীলন প্রয়োজন।`
        : `Needs focused attention and regular practice in ${failedNames[0]}.`;
    }
    if (failedNames.length === 2) {
      return isBn
        ? `${failedNames.join(' ও ')} বিষয়ে বিশেষ যত্ন ও নিয়মিত রিভিশন প্রয়োজন।`
        : `Needs special attention and consistent revision in ${failedNames.join(' and ')}.`;
    }
    return isBn
      ? 'নিবিড় একাডেমিক তত্ত্বাবধান, নিয়মিত উপস্থিতি এবং অভিভাবকের সহযোগিতা প্রয়োজন।'
      : 'Needs intensive academic guidance, regular attendance, and guardian support.';
  }
  if (row.gpa >= 4.75) {
    return isBn
      ? 'অসাধারণ কৃতিত্ব! এই ধারাবাহিকতা বজায় রাখুন।'
      : 'Outstanding academic performance! Keep up this excellent standard.';
  }
  if (row.gpa >= 4.0) {
    return isBn
      ? 'খুবই ভালো ফলাফল। আরও উন্নতির জন্য নিয়মিত চর্চা চালিয়ে যান।'
      : 'Very good performance. Maintain consistency to achieve top distinction.';
  }
  if (row.gpa >= 3.0) {
    return isBn
      ? 'ভালো অগ্রগতি। নিয়মিত অধ্যয়নে ফলাফল আরও উন্নত হবে।'
      : 'Good progress. Dedicated study will bring even stronger results.';
  }
  return isBn
    ? 'সন্তোষজনক ফলাফল। ভবিষ্যতে আরও ভালো করার জন্য নিয়মিত অনুশীলন জরুরি।'
    : 'Satisfactory result. Regular practice is encouraged for stronger performance.';
}

export const AcademicTranscriptSheet: React.FC<AcademicTranscriptSheetProps> = ({
  institute,
  resultDoc,
  row,
  student,
  gradeRules,
  classOrder,
  options,
  sheetRef,
}) => {
  const { tx, lang } = useLanguage();
  const isBn = lang === 'bn';
  const isClassic = options.template === 'classic';

  const normalizedRules = useMemo(() => {
    const source =
      gradeRules && gradeRules.length > 0
        ? gradeRules
        : resultDoc.gradingScale === 'cgpa4'
          ? DEFAULT_CGPA4_RULES
          : DEFAULT_GPA5_RULES;
    const sorted = [...source].sort((a, b) => b.minPct - a.minPct);
    return sorted.map((rule, idx) => {
      const upper = idx === 0 ? 100 : sorted[idx - 1].minPct - 1;
      const range =
        rule.minPct === 0 && upper <= 32
          ? `0–${Math.max(0, upper)}`
          : `${rule.minPct}–${Math.max(rule.minPct, upper)}`;
      return { ...rule, range };
    });
  }, [gradeRules, resultDoc.gradingScale]);

  const analytics = useMemo(() => {
    const highestBySub: Record<string, number> = {};
    const avgBySub: Record<string, number> = {};
    const hasPracticalBySub: Record<string, boolean> = {};
    const hasCtBySub: Record<string, boolean> = {};

    for (const col of resultDoc.subjectColumns) {
      let max = 0;
      let sum = 0;
      let count = 0;
      let anyPr = false;
      let anyCt = false;
      for (const r of resultDoc.rows) {
        const sub = r.subjects[col.subjectId];
        if (!sub) continue;
        if (!sub.absent) {
          if (sub.total > max) max = sub.total;
          sum += sub.total;
          count += 1;
        }
        if ((sub.practical || 0) > 0) anyPr = true;
        if (sub.ctMark !== undefined && sub.ctMark !== null) anyCt = true;
      }
      highestBySub[col.subjectId] = max;
      avgBySub[col.subjectId] = count > 0 ? Math.round((sum / count) * 10) / 10 : 0;
      hasPracticalBySub[col.subjectId] = anyPr;
      hasCtBySub[col.subjectId] = anyCt;
    }

    const failedNames: string[] = [];
    const absentNames: string[] = [];
    let mainGpaSum = 0;
    let mainCount = 0;
    let hasOptional = false;
    let mainFailed = false;

    for (const col of resultDoc.subjectColumns) {
      const sub = row.subjects[col.subjectId];
      if (!sub) continue;
      const isOpt = Boolean(sub.fourthSubject || col.subjectType === 'Optional (4th)');
      if (isOpt) {
        hasOptional = true;
      } else {
        mainCount += 1;
        mainGpaSum += sub.gpa;
        if (!sub.passed || sub.absent) mainFailed = true;
      }
      if (sub.absent) {
        absentNames.push(col.subjectName);
      } else if (!sub.passed && !isOpt) {
        failedNames.push(col.subjectName);
      }
    }

    const gpaWithoutOptional =
      hasOptional && mainCount > 0 ? (mainFailed ? 0 : mainGpaSum / mainCount) : null;

    const totalPct =
      row.totalFull > 0 ? Number(((row.totalObtained / row.totalFull) * 100).toFixed(2)) : 0;

    return {
      highestBySub,
      avgBySub,
      hasPracticalBySub,
      hasCtBySub,
      failedNames,
      absentNames,
      hasOptional,
      gpaWithoutOptional,
      totalPct,
    };
  }, [resultDoc, row]);

  const subjectRows = useMemo(
    () =>
      resultDoc.subjectColumns
        .map((col) => ({ col, sub: row.subjects[col.subjectId] }))
        .filter((x): x is { col: (typeof resultDoc.subjectColumns)[number]; sub: NonNullable<(typeof row.subjects)[string]> } => Boolean(x.sub)),
    [resultDoc.subjectColumns, row.subjects]
  );

  const serialNo = useMemo(() => {
    const cleanCode = (institute.code || 'INST').replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'INST';
    const cleanYear = (resultDoc.academicYear || '').replace(/[^0-9]/g, '').slice(-4) || '2026';
    const cleanStu = (row.studentCode || row.roll || row.studentId).replace(/[^A-Za-z0-9]/g, '').slice(-6);
    return `TR-${cleanCode}-${cleanYear}-${cleanStu}`;
  }, [institute.code, resultDoc.academicYear, row.studentCode, row.roll, row.studentId]);

  const verificationCode = useMemo(() => {
    const marksDigest = subjectRows.map((x) => `${x.col.subjectCode}:${x.sub.total}:${x.sub.absent ? 'A' : 'P'}`).join('|');
    const payload = `${institute.id}|${resultDoc.resultId}|${row.studentId}|${row.totalObtained}|${row.gpa.toFixed(2)}|${row.letterGrade}|${marksDigest}`;
    return computeVerificationCode(payload);
  }, [institute.id, resultDoc.resultId, row, subjectRows]);

  const promotionLabel = useMemo(() => {
    if (!options.showPromotion) return null;
    if (!row.passed) {
      return isBn ? 'উত্তীর্ণ নয় (অনুত্তীর্ণ)' : 'Not Promoted';
    }
    if (classOrder && classOrder.length > 0) {
      const idx = classOrder.findIndex(
        (c) => c.trim().toLowerCase() === resultDoc.className.trim().toLowerCase()
      );
      if (idx >= 0 && idx < classOrder.length - 1) {
        const nextClass = classOrder[idx + 1];
        return isBn ? `${nextClass} শ্রেণিতে উত্তীর্ণ` : `Promoted to ${nextClass}`;
      }
    }
    return isBn ? 'পরবর্তী শ্রেণিতে উত্তীর্ণ' : 'Promoted';
  }, [options.showPromotion, row.passed, classOrder, resultDoc.className, isBn]);

  const remarkText =
    options.customRemark.trim() ||
    buildAutoRemark(row, analytics.failedNames, analytics.absentNames, isBn);

  const issueDate = formatDateReadable(new Date());
  const fatherName = student?.fatherName || student?.guardianName || '';
  const motherName = student?.motherName || '';
  const initials = (row.name || 'S')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  const scaleTitle =
    resultDoc.gradingScale === 'cgpa4' ? 'CGPA (4.00)' : 'GPA (5.00)';

  const instituteHeading =
    isBn && institute.nameBn ? institute.nameBn : institute.name;

  const isAnnualExam = /annual|final/i.test(resultDoc.examTitle);

  return (
    <div
      ref={sheetRef}
      className={`relative bg-white text-slate-900 overflow-hidden ${
        isClassic
          ? 'p-2.5 sm:p-4 border-[3px] border-double border-[#0f4c5c] print:border-[#0f4c5c]'
          : 'border border-slate-200 rounded-xl print:rounded-none'
      }`}
    >
      {/* Top Accent Bar for Modern Template */}
      {!isClassic && (
        <div
          className="h-2 w-full"
          style={{ background: 'linear-gradient(90deg, #0f4c5c 0%, #0f8f7f 55%, #1e40af 100%)' }}
        />
      )}

      {/* Inner Ornamental Frame for Classic Template */}
      <div
        className={`relative ${
          isClassic
            ? 'border border-[#0f4c5c]/45 p-4 sm:p-6'
            : 'p-4 sm:p-7'
        }`}
      >
        {/* Classic Corner Flourishes */}
        {isClassic && (
          <>
            <span className="pointer-events-none absolute top-1 left-1 w-4 h-4 border-t-2 border-l-2 border-[#b48a3e]" />
            <span className="pointer-events-none absolute top-1 right-1 w-4 h-4 border-t-2 border-r-2 border-[#b48a3e]" />
            <span className="pointer-events-none absolute bottom-1 left-1 w-4 h-4 border-b-2 border-l-2 border-[#b48a3e]" />
            <span className="pointer-events-none absolute bottom-1 right-1 w-4 h-4 border-b-2 border-r-2 border-[#b48a3e]" />
          </>
        )}

        {/* Watermark Background Logo */}
        {options.showWatermark && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden opacity-[0.055] select-none"
          >
            {institute.logoDataUrl ? (
              <img
                src={institute.logoDataUrl}
                alt=""
                className="w-[290px] h-[290px] object-contain grayscale"
              />
            ) : (
              <div className="w-[280px] h-[280px] rounded-full border-[6px] border-[#0f4c5c] flex items-center justify-center text-[68px] font-black text-[#0f4c5c] tracking-widest">
                {institute.logoInitials || institute.code?.slice(0, 3) || 'EDU'}
              </div>
            )}
          </div>
        )}

        <div className="relative z-10 space-y-4">
          {/* Header Section */}
          <div
            className={`pb-3.5 ${
              isClassic ? 'border-b-2 border-[#0f4c5c]/25' : 'border-b border-slate-200'
            }`}
          >
            <div className="flex flex-col sm:flex-row print:flex-row items-center sm:items-start print:items-start justify-between gap-3">
              {/* Left: Institute Logo */}
              <div className="shrink-0 flex items-center justify-center">
                {institute.logoDataUrl ? (
                  <img
                    src={institute.logoDataUrl}
                    alt={institute.name}
                    className="w-[62px] h-[62px] sm:w-[70px] sm:h-[70px] object-contain rounded-lg border border-slate-200 bg-white p-0.5"
                  />
                ) : (
                  <div className="w-[62px] h-[62px] sm:w-[70px] sm:h-[70px] rounded-full bg-[#0f4c5c] text-white flex items-center justify-center font-extrabold text-lg tracking-wider border-2 border-[#b48a3e]">
                    {institute.logoInitials || 'SCH'}
                  </div>
                )}
              </div>

              {/* Center: Institute Title & Transcript Banner */}
              <div className="flex-1 text-center min-w-0">
                <h2
                  className={`text-lg sm:text-[21px] font-extrabold leading-tight tracking-tight text-[#0f2f38] ${
                    isClassic ? 'font-serif' : ''
                  }`}
                >
                  {instituteHeading}
                </h2>
                <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                  {institute.address}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-[10.5px] font-semibold text-slate-700 mt-1">
                  {institute.code && <span>EIIN / Code: {institute.code}</span>}
                  {institute.phone && <span>Phone: {institute.phone}</span>}
                </div>

                <div className="mt-2 inline-flex items-center gap-2 px-4 py-1 rounded-full bg-[#0f4c5c] text-white text-[11px] sm:text-[11.5px] font-bold uppercase tracking-wider">
                  <Award className="w-3.5 h-3.5 text-[#f0d08a]" />
                  <span>
                    {tx('Academic Transcript', 'একাডেমিক ট্রান্সক্রিপ্ট')} — {resultDoc.examTitle}
                  </span>
                </div>
              </div>

              {/* Right: Compact Official Grading Scale Table */}
              {options.showGradeScale ? (
                <div className="shrink-0 w-[166px] border border-[#0f4c5c]/40 rounded-[6px] overflow-hidden bg-white">
                  <div className="bg-[#0f4c5c] text-white text-[9.5px] font-bold text-center py-0.5 tracking-wide uppercase">
                    {tx('Grading Scale', 'গ্রেডিং স্কেল')} ({scaleTitle})
                  </div>
                  <table className="w-full text-[9px] leading-tight border-collapse">
                    <thead>
                      <tr className="bg-[#edf6f8] text-[#0f4c5c] font-bold border-b border-[#0f4c5c]/20">
                        <th className="py-0.5 px-1.5 text-left">Marks</th>
                        <th className="py-0.5 px-1 text-center">Grade</th>
                        <th className="py-0.5 px-1.5 text-right">GP</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80">
                      {normalizedRules.map((rule) => (
                        <tr key={`${rule.grade}-${rule.minPct}`}>
                          <td className="py-[2px] px-1.5 font-mono-num text-slate-700">
                            {rule.range}
                          </td>
                          <td
                            className={`py-[2px] px-1 text-center font-bold ${
                              rule.grade === 'F' ? 'text-rose-700' : 'text-slate-900'
                            }`}
                          >
                            {rule.grade}
                          </td>
                          <td className="py-[2px] px-1.5 text-right font-mono-num text-slate-800">
                            {rule.point.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="hidden sm:block print:block w-[70px] shrink-0" />
              )}
            </div>
          </div>

          {/* Student Identity Card + Passport Photo */}
          <div className="flex flex-col-reverse sm:flex-row print:flex-row items-stretch gap-3">
            <div
              className={`flex-1 grid grid-cols-2 sm:grid-cols-3 print:grid-cols-3 gap-x-4 gap-y-2 p-3 rounded-[8px] border text-[11px] ${
                isClassic
                  ? 'bg-[#f8fcfc] border-[#0f4c5c]/30'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div>
                <div className="text-[9.5px] uppercase tracking-wider font-semibold text-slate-500">
                  {tx('Student Name', 'শিক্ষার্থীর নাম')}
                </div>
                <div className="font-extrabold text-[12.5px] text-slate-900 mt-0.5 leading-tight">
                  {row.name}
                  {isBn && student?.nameBn ? (
                    <span className="block text-[11px] font-semibold text-slate-700">
                      {student.nameBn}
                    </span>
                  ) : null}
                </div>
              </div>
              <div>
                <div className="text-[9.5px] uppercase tracking-wider font-semibold text-slate-500">
                  {tx('Roll No. / Student ID', 'রোল ও শিক্ষার্থী আইডি')}
                </div>
                <div className="font-mono-num font-extrabold text-[12px] text-[#0f4c5c] mt-0.5">
                  {row.roll} <span className="text-slate-400 font-normal">·</span> {row.studentCode}
                </div>
              </div>
              <div>
                <div className="text-[9.5px] uppercase tracking-wider font-semibold text-slate-500">
                  {tx('Class & Section', 'শ্রেণি ও শাখা')}
                </div>
                <div className="font-bold text-slate-900 mt-0.5">
                  {resultDoc.className} ({resultDoc.section}) · {resultDoc.department}
                </div>
              </div>

              {fatherName && (
                <div>
                  <div className="text-[9.5px] uppercase tracking-wider font-semibold text-slate-500">
                    {tx("Father's Name", 'পিতার নাম')}
                  </div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {isBn && student?.fatherNameBn ? student.fatherNameBn : fatherName}
                  </div>
                </div>
              )}
              {motherName && (
                <div>
                  <div className="text-[9.5px] uppercase tracking-wider font-semibold text-slate-500">
                    {tx("Mother's Name", 'মাতার নাম')}
                  </div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {isBn && student?.motherNameBn ? student.motherNameBn : motherName}
                  </div>
                </div>
              )}
              <div>
                <div className="text-[9.5px] uppercase tracking-wider font-semibold text-slate-500">
                  {tx('Group / Shift / Year', 'গ্রুপ / শিফট / শিক্ষাবর্ষ')}
                </div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {row.group} · {resultDoc.shift} · {student?.session || resultDoc.academicYear}
                </div>
              </div>

              {student?.registrationNo && (
                <div>
                  <div className="text-[9.5px] uppercase tracking-wider font-semibold text-slate-500">
                    {tx('Registration No.', 'রেজিস্ট্রেশন নম্বর')}
                  </div>
                  <div className="font-mono-num font-semibold text-slate-900 mt-0.5">
                    {student.registrationNo}
                  </div>
                </div>
              )}
              {student?.dateOfBirth && (
                <div>
                  <div className="text-[9.5px] uppercase tracking-wider font-semibold text-slate-500">
                    {tx('Date of Birth', 'জন্মতারিখ')}
                  </div>
                  <div className="font-mono-num font-semibold text-slate-900 mt-0.5">
                    {student.dateOfBirth}
                  </div>
                </div>
              )}
            </div>

            {options.showPhoto && (
              <div className="shrink-0 self-center sm:self-stretch print:self-stretch flex items-center justify-center">
                <div className="w-[82px] h-[98px] rounded-[7px] border-2 border-[#0f4c5c]/35 bg-white overflow-hidden flex items-center justify-center">
                  {student?.photoUrl ? (
                    <img
                      src={student.photoUrl}
                      alt={row.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="text-center px-1">
                      <div className="w-10 h-10 rounded-full bg-[#edf6f8] text-[#0f4c5c] font-bold text-sm flex items-center justify-center mx-auto">
                        {initials}
                      </div>
                      <div className="text-[8.5px] font-semibold text-slate-400 uppercase mt-1">
                        Photo
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Marks Table */}
          <div className="overflow-x-auto print:overflow-visible rounded-[8px] border border-[#0f4c5c]/40">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr
                  className={`text-white font-bold ${
                    isClassic ? 'bg-[#0f4c5c]' : 'bg-slate-800'
                  }`}
                >
                  <th className="py-2 px-2 text-left border-r border-white/15 w-[52px]">
                    {tx('Code', 'কোড')}
                  </th>
                  <th className="py-2 px-2.5 text-left border-r border-white/15">
                    {tx('Subject Name', 'বিষয়ের নাম')}
                  </th>
                  <th className="py-2 px-2 text-center border-r border-white/15 w-[44px]">
                    {tx('Full', 'পূর্ণ')}
                  </th>
                  <th className="py-2 px-2 text-center border-r border-white/15 w-[48px]">
                    {tx('WR', 'লিখিত')}
                  </th>
                  <th className="py-2 px-2 text-center border-r border-white/15 w-[46px]">
                    {tx('MCQ', 'নৈর্ব.')}
                  </th>
                  <th className="py-2 px-2 text-center border-r border-white/15 w-[44px]">
                    {tx('PR', 'ব্যব.')}
                  </th>
                  <th className="py-2 px-2 text-center border-r border-white/15 w-[40px]">
                    {tx('CT', 'সিটি')}
                  </th>
                  <th className="py-2 px-2 text-center border-r border-white/15 w-[52px]">
                    {tx('Total', 'মোট')}
                  </th>
                  {options.showHighest && (
                    <th className="py-2 px-2 text-center border-r border-white/15 w-[56px]">
                      {tx('Highest', 'সর্বোচ্চ')}
                    </th>
                  )}
                  <th className="py-2 px-2 text-center border-r border-white/15 w-[50px]">
                    {tx('Grade', 'গ্রেড')}
                  </th>
                  <th className="py-2 px-2 text-center w-[48px]">
                    {tx('GP', 'জিপি')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {subjectRows.map(({ col, sub }, idx) => {
                  const isOpt = Boolean(
                    sub.fourthSubject || col.subjectType === 'Optional (4th)'
                  );
                  const isFailedOrAbsent = sub.absent || !sub.passed;
                  const showPr = analytics.hasPracticalBySub[col.subjectId] || (sub.practical || 0) > 0;
                  const showCt = analytics.hasCtBySub[col.subjectId] || sub.ctMark !== undefined;
                  const highest = analytics.highestBySub[col.subjectId] ?? 0;
                  return (
                    <tr
                      key={col.subjectId}
                      className={
                        isFailedOrAbsent
                          ? 'bg-rose-50/85'
                          : idx % 2 === 1
                            ? 'bg-slate-50/60'
                            : 'bg-white'
                      }
                    >
                      <td className="py-1.5 px-2 font-mono-num text-slate-600 border-r border-slate-200/80">
                        {col.subjectCode}
                      </td>
                      <td className="py-1.5 px-2.5 font-semibold text-slate-900 border-r border-slate-200/80">
                        <span>{col.subjectName}</span>
                        {isOpt && (
                          <span className="ml-1.5 inline-block text-[9px] font-bold px-1.5 py-[1px] rounded bg-indigo-50 text-indigo-700 border border-indigo-200 align-middle">
                            {tx('Optional', '৪র্থ')}
                          </span>
                        )}
                        {sub.graceApplied ? (
                          <span className="ml-1.5 inline-block text-[9px] font-bold px-1.5 py-[1px] rounded bg-amber-50 text-amber-800 border border-amber-200 align-middle">
                            +{sub.graceApplied}G
                          </span>
                        ) : null}
                      </td>
                      <td className="py-1.5 px-2 text-center font-mono-num text-slate-600 border-r border-slate-200/80">
                        {sub.fullMarks || col.fullMarks}
                      </td>
                      <td className="py-1.5 px-2 text-center font-mono-num border-r border-slate-200/80">
                        {sub.absent ? (
                          <span className="text-[10px] font-bold text-rose-700">AB</span>
                        ) : (
                          sub.written
                        )}
                      </td>
                      <td className="py-1.5 px-2 text-center font-mono-num border-r border-slate-200/80">
                        {sub.absent ? (
                          <span className="text-[10px] font-bold text-rose-700">AB</span>
                        ) : (
                          sub.mcq
                        )}
                      </td>
                      <td className="py-1.5 px-2 text-center font-mono-num text-slate-600 border-r border-slate-200/80">
                        {sub.absent ? '—' : showPr ? sub.practical : '—'}
                      </td>
                      <td className="py-1.5 px-2 text-center font-mono-num text-slate-600 border-r border-slate-200/80">
                        {sub.absent ? '—' : showCt ? sub.ctMark ?? '—' : '—'}
                      </td>
                      <td
                        className={`py-1.5 px-2 text-center font-mono-num font-extrabold border-r border-slate-200/80 ${
                          isFailedOrAbsent ? 'text-rose-700' : 'text-slate-900'
                        }`}
                      >
                        {sub.absent ? 'AB' : sub.total}
                      </td>
                      {options.showHighest && (
                        <td className="py-1.5 px-2 text-center font-mono-num text-[#0f4c5c] font-semibold border-r border-slate-200/80">
                          {highest > 0 ? highest : '—'}
                        </td>
                      )}
                      <td className="py-1.5 px-2 text-center border-r border-slate-200/80">
                        <span
                          className={`inline-block min-w-[26px] text-[10.5px] font-extrabold px-1.5 py-[1px] rounded ${
                            isFailedOrAbsent
                              ? 'bg-rose-600 text-white'
                              : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          {sub.absent ? 'AB' : sub.grade}
                        </span>
                      </td>
                      <td
                        className={`py-1.5 px-2 text-center font-mono-num font-bold ${
                          isFailedOrAbsent ? 'text-rose-700' : 'text-slate-900'
                        }`}
                      >
                        {sub.gpa.toFixed(2)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-[#edf6f8] border-t-2 border-[#0f4c5c]/40 font-extrabold text-[#0f2f38]">
                  <td colSpan={2} className="py-2 px-2.5 text-left border-r border-slate-200">
                    {tx('Grand Total & Overall Result', 'সর্বমোট নম্বর ও সামগ্রিক ফলাফল')}
                    <span className="ml-2 font-mono-num text-[10.5px] font-bold text-[#0f4c5c]">
                      ({analytics.totalPct.toFixed(2)}%)
                    </span>
                  </td>
                  <td className="py-2 px-2 text-center font-mono-num border-r border-slate-200">
                    {row.totalFull}
                  </td>
                  <td colSpan={4} className="py-2 px-2 text-center text-[10px] font-semibold text-slate-600 border-r border-slate-200">
                    {analytics.hasOptional
                      ? tx('Includes optional subject adjustment', 'ঐচ্ছিক বিষয়ের হিসাবসহ')
                      : `${subjectRows.length} ${tx('Subjects', 'টি বিষয়')}`}
                  </td>
                  <td className="py-2 px-2 text-center font-mono-num text-[12px] border-r border-slate-200">
                    {row.totalObtained}
                  </td>
                  {options.showHighest && (
                    <td className="py-2 px-2 text-center font-mono-num text-[10.5px] text-[#0f4c5c] border-r border-slate-200">
                      {resultDoc.summary.highestTotal}
                    </td>
                  )}
                  <td
                    className={`py-2 px-2 text-center border-r border-slate-200 ${
                      row.passed ? 'text-emerald-800' : 'text-rose-700'
                    }`}
                  >
                    {row.letterGrade}
                  </td>
                  <td
                    className={`py-2 px-2 text-center font-mono-num ${
                      row.passed ? 'text-[#0f4c5c]' : 'text-rose-700'
                    }`}
                  >
                    {row.gpa.toFixed(2)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Failed / Absent Subjects Callout */}
          {(analytics.failedNames.length > 0 || analytics.absentNames.length > 0) && (
            <div className="rounded-[8px] border border-rose-200 bg-rose-50/80 px-3 py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-rose-800">
              {analytics.failedNames.length > 0 && (
                <div className="flex items-center gap-1.5 font-semibold">
                  <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                  <span>
                    {tx(
                      `Failed in ${analytics.failedNames.length} subject(s):`,
                      `অকৃতকার্য বিষয় (${analytics.failedNames.length}টি):`
                    )}{' '}
                    <strong className="text-rose-900">{analytics.failedNames.join(', ')}</strong>
                  </span>
                </div>
              )}
              {analytics.absentNames.length > 0 && (
                <div className="flex items-center gap-1.5 font-semibold">
                  <span>
                    {tx(
                      `Absent in ${analytics.absentNames.length} subject(s):`,
                      `অনুপস্থিত বিষয় (${analytics.absentNames.length}টি):`
                    )}{' '}
                    <strong className="text-rose-900">{analytics.absentNames.join(', ')}</strong>
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 print:grid-cols-5 gap-2">
            <div className="p-2.5 rounded-[8px] border border-[#0f4c5c]/25 bg-[#f8fcfc] text-center">
              <div className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-500">
                {tx('Marks Obtained', 'প্রাপ্ত নম্বর')}
              </div>
              <div className="text-[13px] font-extrabold font-mono-num text-slate-900 mt-0.5">
                {row.totalObtained} / {row.totalFull}
              </div>
              <div className="text-[10px] font-bold text-[#0f4c5c] font-mono-num">
                {analytics.totalPct.toFixed(2)}%
              </div>
            </div>

            <div className="p-2.5 rounded-[8px] border border-[#0f4c5c]/25 bg-[#f8fcfc] text-center">
              <div className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-500">
                {resultDoc.gradingScale === 'cgpa4' ? 'Final CGPA' : 'Final GPA'}
              </div>
              <div
                className={`text-[15px] font-extrabold font-mono-num mt-0.5 leading-tight ${
                  row.passed ? 'text-[#0f4c5c]' : 'text-rose-700'
                }`}
              >
                {row.gpa.toFixed(2)}
              </div>
              {analytics.gpaWithoutOptional !== null && (
                <div className="text-[9.5px] font-semibold text-slate-500 font-mono-num">
                  W/O 4th: {analytics.gpaWithoutOptional.toFixed(2)}
                </div>
              )}
            </div>

            <div className="p-2.5 rounded-[8px] border border-[#0f4c5c]/25 bg-[#f8fcfc] text-center">
              <div className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-500">
                {tx('Overall Grade', 'সামগ্রিক গ্রেড')}
              </div>
              <div
                className={`text-[15px] font-extrabold mt-0.5 leading-tight ${
                  row.passed ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {row.letterGrade}
              </div>
            </div>

            <div className="p-2.5 rounded-[8px] border border-[#0f4c5c]/25 bg-[#f8fcfc] text-center">
              <div className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-500">
                {tx('Merit Position', 'মেধাক্রম')}
              </div>
              <div className="text-[13px] font-extrabold font-mono-num text-slate-900 mt-0.5">
                {row.meritPosition > 0
                  ? `${getOrdinal(row.meritPosition)}`
                  : '—'}
              </div>
              <div className="text-[9.5px] font-semibold text-slate-500 font-mono-num">
                {tx('of', 'মোট')} {resultDoc.rows.length} {tx('students', 'জন')}
              </div>
            </div>

            <div
              className={`col-span-2 sm:col-span-1 print:col-span-1 p-2.5 rounded-[8px] border text-center ${
                row.passed
                  ? 'border-emerald-300 bg-emerald-50/80'
                  : 'border-rose-300 bg-rose-50/80'
              }`}
            >
              <div className="text-[9.5px] font-semibold uppercase tracking-wide text-slate-600">
                {tx('Final Status', 'ফলাফল')}
              </div>
              <div
                className={`text-[13px] font-extrabold mt-0.5 inline-flex items-center gap-1 ${
                  row.passed ? 'text-emerald-800' : 'text-rose-700'
                }`}
              >
                {row.passed ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{row.passed ? tx('PASSED', 'উত্তীর্ণ') : tx('FAILED', 'অনুত্তীর্ণ')}</span>
              </div>
              {(promotionLabel || isAnnualExam) && options.showPromotion && promotionLabel && (
                <div className="text-[9.5px] font-bold text-slate-700 leading-tight mt-0.5">
                  {promotionLabel}
                </div>
              )}
            </div>
          </div>

          {/* Attendance & Co-curricular Strip */}
          {(row.presentDays !== undefined ||
            row.attendanceScore !== undefined ||
            row.cocurricularScore !== undefined) && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] bg-[#f8fcfc] border border-[#0f4c5c]/20 rounded-[8px] px-3 py-1.5 text-slate-700">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {row.presentDays !== undefined && (
                  <span>
                    <strong>{tx('Attendance', 'উপস্থিতি')}:</strong>{' '}
                    <span className="font-mono-num">
                      {row.presentDays}
                      {row.workingDays ? ` / ${row.workingDays} (${Math.round((row.presentDays / Math.max(1, row.workingDays)) * 100)}%)` : ''}
                    </span>
                  </span>
                )}
                {row.attendanceScore !== undefined && (
                  <span>
                    <strong>{tx('Attendance Mark', 'উপস্থিতি নম্বর')}:</strong>{' '}
                    <span className="font-mono-num">{row.attendanceScore}</span>
                  </span>
                )}
                {row.cocurricularScore !== undefined && (
                  <span>
                    <strong>{tx('Co-Curricular', 'সহ-শিক্ষা')}:</strong>{' '}
                    <span className="font-mono-num">{row.cocurricularScore}</span>
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Optional Subject-wise Performance Mini Chart */}
          {options.showChart && subjectRows.length > 0 && (
            <div className="rounded-[8px] border border-slate-200 bg-white p-2.5">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#0f4c5c]">
                  {tx('Subject Performance vs Class Highest (%)', 'বিষয়ভিত্তিক দক্ষতা ও সর্বোচ্চ নম্বর (%)')}
                </span>
                <div className="flex items-center gap-3 text-[9.5px] font-semibold text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-xs bg-[#0f8f7f]" />
                    {tx('Student', 'শিক্ষার্থী')}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-xs bg-slate-300" />
                    {tx('Highest', 'সর্বোচ্চ')}
                  </span>
                </div>
              </div>
              <div className="space-y-1">
                {subjectRows.map(({ col, sub }) => {
                  const full = Math.max(1, sub.fullMarks || col.fullMarks || 100);
                  const stuPct = sub.absent ? 0 : Math.min(100, Math.round((sub.total / full) * 100));
                  const highPct = Math.min(
                    100,
                    Math.round(((analytics.highestBySub[col.subjectId] || 0) / full) * 100)
                  );
                  return (
                    <div key={col.subjectId} className="grid grid-cols-[110px_1fr_40px] items-center gap-2 text-[9.5px]">
                      <span className="truncate font-semibold text-slate-700">{col.subjectName}</span>
                      <div className="relative h-2.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="absolute inset-y-0 left-0 rounded-full bg-slate-300/80"
                          style={{ width: `${highPct}%` }}
                        />
                        <div
                          className={`absolute inset-y-0 left-0 rounded-full ${
                            sub.absent || !sub.passed ? 'bg-rose-500' : 'bg-[#0f8f7f]'
                          }`}
                          style={{ width: `${stuPct}%` }}
                        />
                      </div>
                      <span className="text-right font-mono-num font-bold text-slate-700">
                        {sub.absent ? 'AB' : `${stuPct}%`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Teacher's Remark Box */}
          <div className="rounded-[8px] border border-[#0f4c5c]/25 bg-[#f8fcfc] px-3 py-2 flex items-start gap-2 text-[11px]">
            <span className="font-bold text-[#0f4c5c] shrink-0">
              {tx("Class Teacher's Remarks:", 'শ্রেণি শিক্ষকের মন্তব্য:')}
            </span>
            <span className="text-slate-800 italic leading-snug">{remarkText}</span>
          </div>

          {/* Signatures + Official Verification Seal Footer */}
          <div className="pt-5 grid grid-cols-12 gap-3 items-end">
            {/* Verification Metadata */}
            <div className="col-span-12 sm:col-span-4 print:col-span-4">
              {options.showVerification && (
                <div className="flex items-center gap-2.5 rounded-[8px] border border-[#0f4c5c]/30 bg-[#f4fafb] p-2">
                  {/* Clean SVG Institutional Seal */}
                  <svg
                    viewBox="0 0 80 80"
                    className="w-[52px] h-[52px] shrink-0 text-[#0f4c5c]"
                    aria-hidden="true"
                  >
                    <circle cx="40" cy="40" r="36" fill="none" stroke="currentColor" strokeWidth="2.5" />
                    <circle cx="40" cy="40" r="30" fill="none" stroke="#b48a3e" strokeWidth="1.2" strokeDasharray="3 2" />
                    <text
                      x="40"
                      y="33"
                      textAnchor="middle"
                      fontSize="7.5"
                      fontWeight="800"
                      fill="currentColor"
                      letterSpacing="0.8"
                    >
                      VERIFIED
                    </text>
                    <text
                      x="40"
                      y="45"
                      textAnchor="middle"
                      fontSize="9"
                      fontWeight="800"
                      fill="#b48a3e"
                    >
                      {institute.code ? institute.code.slice(0, 7) : 'OFFICIAL'}
                    </text>
                    <text
                      x="40"
                      y="56"
                      textAnchor="middle"
                      fontSize="6.5"
                      fontWeight="700"
                      fill="currentColor"
                    >
                      {resultDoc.academicYear}
                    </text>
                  </svg>
                  <div className="min-w-0 text-[9px] leading-snug text-slate-600 space-y-0.5">
                    <div className="flex items-center gap-1 font-bold text-[#0f4c5c]">
                      <ShieldCheck className="w-3 h-3 shrink-0" />
                      <span>{resultDoc.published ? tx('Published Official', 'প্রকাশিত ও যাচাইকৃত') : tx('Draft Preview', 'খসড়া প্রিভিউ')}</span>
                    </div>
                    <div className="font-mono-num truncate">
                      <strong>SL:</strong> {serialNo}
                    </div>
                    <div className="font-mono-num truncate">
                      <strong>Code:</strong> {verificationCode}
                    </div>
                    <div>
                      <strong>Issued:</strong> {issueDate}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 3 Signatures */}
            <div className="col-span-12 sm:col-span-8 print:col-span-8 grid grid-cols-3 gap-3 text-center text-[10px] text-slate-700 pt-5 sm:pt-0">
              <div className="border-t border-slate-500 pt-1.5">
                <div className="font-bold text-slate-900">
                  {tx('Class Teacher', 'শ্রেণি শিক্ষক')}
                </div>
                <div className="text-[9px] text-slate-500">
                  {tx('Signature & Date', 'স্বাক্ষর ও তারিখ')}
                </div>
              </div>
              <div className="border-t border-slate-500 pt-1.5">
                <div className="font-bold text-slate-900">
                  {tx('Controller of Exams', 'পরীক্ষা নিয়ন্ত্রক')}
                </div>
                <div className="text-[9px] text-slate-500">
                  {tx('Signature & Seal', 'স্বাক্ষর ও সিল')}
                </div>
              </div>
              <div className="border-t border-slate-500 pt-1.5">
                <div className="font-bold text-slate-900">
                  {tx('Principal / Head', 'অধ্যক্ষ / প্রধান শিক্ষক')}
                </div>
                <div className="text-[9px] text-slate-500 truncate">
                  {institute.principalName || tx('Signature & Seal', 'স্বাক্ষর ও সিল')}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
