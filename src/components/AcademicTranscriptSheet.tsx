import React, { useEffect, useMemo, useState } from 'react';
import { Award, CheckCircle2, ShieldCheck, TrendingDown, TrendingUp, XCircle } from 'lucide-react';
import type {
  ExamResultDoc,
  ExamStudentTabulationRow,
  GradeRuleItem,
  Institute,
  StudentRecord,
} from '../types/portal';
import { useLanguage } from '../lib/i18n';
import { encodeQrMatrix, qrMatrixToSvgPath } from '../lib/qrCode';
import {
  buildCombinedDisplayRows,
  buildTranscriptSerial,
  buildVerifyUrl,
  computeTranscriptVerificationCode,
  localizeDigits,
  numberToWordsEn,
  type ConductRating,
  type TranscriptAssets,
} from '../lib/transcriptUtils';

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
  showQr: boolean;
  showInWords: boolean;
  combinePapers: boolean;
  bwMode: boolean;
  bnDigits: boolean;
  showPrevComparison: boolean;
  showExtraStudentInfo: boolean;
  customRemark: string;
}

export interface PreviousTermInfo {
  examTitle: string;
  row: ExamStudentTabulationRow;
}

export interface AcademicTranscriptSheetProps {
  institute: Institute;
  resultDoc: ExamResultDoc;
  row: ExamStudentTabulationRow;
  student?: StudentRecord | null;
  gradeRules?: GradeRuleItem[];
  classOrder?: string[];
  assets?: TranscriptAssets;
  conduct?: ConductRating;
  previousTerm?: PreviousTermInfo | null;
  options: TranscriptDisplayOptions;
  sheetRef?: React.Ref<HTMLDivElement>;
  forceDesktopLayout?: boolean;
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
  assets,
  conduct,
  previousTerm,
  options,
  sheetRef,
  forceDesktopLayout = false,
}) => {
  const { tx, lang } = useLanguage();
  const isBn = lang === 'bn';
  const isClassic = options.template === 'classic';
  const bw = options.bwMode;
  const desk = forceDesktopLayout;
  const num = (v: string | number) => localizeDigits(v, options.bnDigits);
  const [photoFailed, setPhotoFailed] = useState(false);

  useEffect(() => {
    setPhotoFailed(false);
  }, [student?.photoUrl]);

  const formatDob = (raw?: string): string => {
    if (!raw) return '';
    const trimmed = raw.trim();
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (!iso) return num(trimmed);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const mIdx = Number(iso[2]) - 1;
    const monthName = months[mIdx];
    if (!monthName) return num(trimmed);
    return num(`${Number(iso[3])} ${monthName} ${iso[1]}`);
  };

  const rawRules = useMemo(
    () =>
      gradeRules && gradeRules.length > 0
        ? gradeRules
        : resultDoc.gradingScale === 'cgpa4'
          ? DEFAULT_CGPA4_RULES
          : DEFAULT_GPA5_RULES,
    [gradeRules, resultDoc.gradingScale]
  );

  const normalizedRules = useMemo(() => {
    const sorted = [...rawRules].sort((a, b) => b.minPct - a.minPct);
    return sorted.map((rule, idx) => {
      const upper = idx === 0 ? 100 : sorted[idx - 1].minPct - 1;
      const range =
        rule.minPct === 0 && upper <= 32
          ? `0–${Math.max(0, upper)}`
          : `${rule.minPct}–${Math.max(rule.minPct, upper)}`;
      return { ...rule, range };
    });
  }, [rawRules]);

  const analytics = useMemo(() => {
    const highestBySub: Record<string, number> = {};
    const hasPracticalBySub: Record<string, boolean> = {};
    const hasCtBySub: Record<string, boolean> = {};

    for (const col of resultDoc.subjectColumns) {
      let max = 0;
      let anyPr = false;
      let anyCt = false;
      for (const r of resultDoc.rows) {
        const sub = r.subjects[col.subjectId];
        if (!sub) continue;
        if (!sub.absent && sub.total > max) max = sub.total;
        if ((sub.practical || 0) > 0) anyPr = true;
        if (sub.ctMark !== undefined && sub.ctMark !== null) anyCt = true;
      }
      highestBySub[col.subjectId] = max;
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
      hasPracticalBySub,
      hasCtBySub,
      failedNames,
      absentNames,
      hasOptional,
      gpaWithoutOptional,
      totalPct,
    };
  }, [resultDoc, row]);

  const rawSubjectRows = useMemo(
    () =>
      resultDoc.subjectColumns
        .map((col) => ({ col, sub: row.subjects[col.subjectId] }))
        .filter(
          (
            x
          ): x is {
            col: (typeof resultDoc.subjectColumns)[number];
            sub: NonNullable<(typeof row.subjects)[string]>;
          } => Boolean(x.sub)
        ),
    [resultDoc.subjectColumns, row.subjects]
  );

  const displayRows = useMemo(
    () => buildCombinedDisplayRows(rawSubjectRows, rawRules, options.combinePapers),
    [rawSubjectRows, rawRules, options.combinePapers]
  );

  const hasAnyCombined = displayRows.some((d) => Boolean(d.combined));

  const serialNo = useMemo(
    () =>
      buildTranscriptSerial(
        institute.code,
        resultDoc.academicYear,
        row.studentCode,
        row.roll,
        row.studentId
      ),
    [institute.code, resultDoc.academicYear, row.studentCode, row.roll, row.studentId]
  );

  const verificationCode = useMemo(
    () => computeTranscriptVerificationCode(institute.id, resultDoc, row),
    [institute.id, resultDoc, row]
  );

  const qrSvg = useMemo(() => {
    if (!options.showQr) return null;
    try {
      const compactUrl = buildVerifyUrl({
        instituteCode: institute.code,
        instituteName: institute.name,
        serialNo,
        studentName: row.name,
        studentCode: row.studentCode,
        roll: row.roll,
        className: resultDoc.className,
        examTitle: resultDoc.examTitle,
        totalObtained: row.totalObtained,
        totalFull: row.totalFull,
        gpa: row.gpa,
        grade: row.letterGrade,
        passed: row.passed,
        verifyCode: verificationCode,
        compact: true,
      });
      const matrix = encodeQrMatrix(compactUrl);
      return qrMatrixToSvgPath(matrix, 2);
    } catch {
      return null;
    }
  }, [
    options.showQr,
    institute.code,
    institute.name,
    serialNo,
    row,
    resultDoc.className,
    resultDoc.examTitle,
    verificationCode,
  ]);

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

  const scaleTitle = resultDoc.gradingScale === 'cgpa4' ? 'CGPA 4.00' : 'GPA 5.00';
  const instituteHeading = isBn && institute.nameBn ? institute.nameBn : institute.name;
  const showCtColumn = useMemo(
    () =>
      displayRows.some(
        (d) => analytics.hasCtBySub[d.col.subjectId] || d.sub.ctMark !== undefined
      ),
    [displayRows, analytics.hasCtBySub]
  );

  const prevDelta = useMemo(() => {
    if (!options.showPrevComparison || !previousTerm) return null;
    const totalDiff = Number((row.totalObtained - previousTerm.row.totalObtained).toFixed(2));
    const gpaDiff = Number((row.gpa - previousTerm.row.gpa).toFixed(2));
    return { examTitle: previousTerm.examTitle, prev: previousTerm.row, totalDiff, gpaDiff };
  }, [options.showPrevComparison, previousTerm, row]);

  // Color tokens that gracefully adapt to B&W Ink-Saver mode
  const accentText = bw ? 'text-black' : 'text-[#0f4c5c]';
  const frameOuterBorder = bw
    ? 'border-[3px] border-double border-black'
    : 'border-[3px] border-double border-[#0f4c5c]';
  const frameInnerBorder = bw ? 'border border-black/60' : 'border border-[#0f4c5c]/45';
  const theadClass = bw
    ? 'bg-neutral-100 text-black border-b-2 border-black'
    : isClassic
      ? 'bg-[#0f4c5c] text-white'
      : 'bg-slate-800 text-white';
  const theadCellBorder = bw ? 'border-r border-black/30' : 'border-r border-white/15';
  const softBoxClass = bw
    ? 'bg-white border-black/45'
    : isClassic
      ? 'bg-[#f8fcfc] border-[#0f4c5c]/30'
      : 'bg-slate-50 border-slate-200';
  const badgeBannerClass = bw
    ? 'border border-black bg-white text-black'
    : 'bg-[#0f4c5c] text-white';

  return (
    <div
      ref={sheetRef}
      className={`relative bg-white text-slate-900 overflow-hidden ${bw ? 'grayscale' : ''} ${
        isClassic
          ? `${desk ? 'p-3.5' : 'p-2 sm:p-3.5'} ${frameOuterBorder}`
          : `${bw ? 'border-2 border-black' : 'border border-slate-200'} ${desk ? 'rounded-none' : 'rounded-xl print:rounded-none'}`
      }`}
    >
      {/* Top Accent Bar for Modern Template */}
      {!isClassic && !bw && (
        <div
          className="h-2 w-full"
          style={{ background: 'linear-gradient(90deg, #0f4c5c 0%, #0f8f7f 55%, #1e40af 100%)' }}
        />
      )}

      <div
        className={`relative ${
          isClassic
            ? `${frameInnerBorder} ${desk ? 'px-6 pt-5 pb-4' : 'px-4 sm:px-6 pt-4 sm:pt-5 pb-3.5 sm:pb-4'}`
            : desk
              ? 'px-6 pt-5 pb-4'
              : 'px-4 sm:px-6 pt-4 sm:pt-5 pb-3.5 sm:pb-4'
        }`}
      >
        {/* Classic Corner Flourishes (inset cleanly so they never overlap content) */}
        {isClassic && (
          <>
            <span className={`pointer-events-none absolute top-1.5 left-1.5 w-3 h-3 border-t-2 border-l-2 ${bw ? 'border-black' : 'border-[#b48a3e]'}`} />
            <span className={`pointer-events-none absolute top-1.5 right-1.5 w-3 h-3 border-t-2 border-r-2 ${bw ? 'border-black' : 'border-[#b48a3e]'}`} />
            <span className={`pointer-events-none absolute bottom-1.5 left-1.5 w-3 h-3 border-b-2 border-l-2 ${bw ? 'border-black' : 'border-[#b48a3e]'}`} />
            <span className={`pointer-events-none absolute bottom-1.5 right-1.5 w-3 h-3 border-b-2 border-r-2 ${bw ? 'border-black' : 'border-[#b48a3e]'}`} />
          </>
        )}

        {/* Watermark Background Logo */}
        {options.showWatermark && !bw && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden opacity-[0.05] select-none"
          >
            {institute.logoDataUrl ? (
              <img
                src={institute.logoDataUrl}
                alt=""
                className="w-[280px] h-[280px] object-contain grayscale"
              />
            ) : (
              <div className="w-[260px] h-[260px] rounded-full border-[6px] border-[#0f4c5c] flex items-center justify-center text-[64px] font-black text-[#0f4c5c] tracking-widest">
                {institute.logoInitials || institute.code?.slice(0, 3) || 'EDU'}
              </div>
            )}
          </div>
        )}

        <div className="relative z-10 space-y-3">
          {/* Header Section */}
          <div className={`pb-3 ${bw ? 'border-b-2 border-black' : 'border-b-2 border-[#0f4c5c]/25'}`}>
            <div
              className={`flex ${
                desk
                  ? 'flex-row items-center'
                  : 'flex-col sm:flex-row print:flex-row items-center print:items-center'
              } justify-between gap-3.5`}
            >
              {/* Left: Institute Logo */}
              <div className="shrink-0 flex items-center justify-center">
                {institute.logoDataUrl ? (
                  <img
                    src={institute.logoDataUrl}
                    alt={institute.name}
                    className={`${desk ? 'w-[74px] h-[74px]' : 'w-[64px] h-[64px] sm:w-[74px] sm:h-[74px]'} object-contain rounded-lg border bg-white p-1 shadow-xs ${
                      bw ? 'border-black' : 'border-[#0f4c5c]/25'
                    }`}
                  />
                ) : (
                  <div
                    className={`${desk ? 'w-[74px] h-[74px]' : 'w-[64px] h-[64px] sm:w-[74px] sm:h-[74px]'} rounded-full flex items-center justify-center font-extrabold text-xl tracking-wider border-[3px] shadow-xs ${
                      bw
                        ? 'bg-white text-black border-black'
                        : 'bg-[#0f4c5c] text-white border-[#b48a3e]'
                    }`}
                  >
                    {institute.logoInitials || 'SCH'}
                  </div>
                )}
              </div>

              {/* Center: Institute Title & Transcript Banner */}
              <div className="flex-1 text-center min-w-0 px-1">
                <h2
                  className={`${desk ? 'text-[21px]' : 'text-lg sm:text-[21px]'} font-extrabold leading-tight tracking-tight ${
                    bw ? 'text-black' : 'text-[#0f2f38]'
                  } ${isClassic ? 'font-serif' : ''}`}
                >
                  {instituteHeading}
                </h2>
                <p className="text-[10.5px] text-slate-600 mt-1 leading-snug">
                  {institute.address}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-[10px] font-semibold text-slate-700 mt-0.5">
                  {institute.code && <span>EIIN / Code: {num(institute.code)}</span>}
                  {institute.phone && <span>Phone: {num(institute.phone)}</span>}
                </div>

                <div className="mt-2 flex items-center justify-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`hidden ${desk ? 'inline-block' : 'sm:inline-block print:inline-block'} h-[1px] flex-1 max-w-[44px] ${
                      bw ? 'bg-black/50' : 'bg-[#b48a3e]/65'
                    }`}
                  />
                  <div
                    className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-0.5 rounded-full text-center leading-snug ${
                      desk ? 'text-[10.5px]' : 'text-[10px] sm:text-[10.5px]'
                    } font-bold uppercase tracking-wider ${badgeBannerClass}`}
                  >
                    <Award className={`w-3.5 h-3.5 ${bw ? 'text-black' : 'text-[#f0d08a]'}`} />
                    <span>
                      {tx('Academic Transcript', 'একাডেমিক ট্রান্সক্রিপ্ট')} — {resultDoc.examTitle}
                    </span>
                  </div>
                  <span
                    aria-hidden="true"
                    className={`hidden ${desk ? 'inline-block' : 'sm:inline-block print:inline-block'} h-[1px] flex-1 max-w-[44px] ${
                      bw ? 'bg-black/50' : 'bg-[#b48a3e]/65'
                    }`}
                  />
                </div>
              </div>

              {/* Right: Compact Official Grading Scale Table */}
              {options.showGradeScale ? (
                <div
                  className={`shrink-0 w-[156px] rounded-[6px] overflow-hidden bg-white border ${
                    bw ? 'border-black' : 'border-[#0f4c5c]/40'
                  }`}
                >
                  <div
                    className={`text-[9px] font-bold text-center py-0.5 tracking-wide uppercase ${
                      bw ? 'bg-neutral-100 text-black border-b border-black' : 'bg-[#0f4c5c] text-white'
                    }`}
                  >
                    {tx('Grading Scale', 'গ্রেডিং স্কেল')} ({scaleTitle})
                  </div>
                  <table className="w-full text-[8.5px] leading-tight border-collapse">
                    <thead>
                      <tr
                        className={`font-bold border-b ${
                          bw ? 'bg-white text-black border-black/40' : 'bg-[#edf6f8] text-[#0f4c5c] border-[#0f4c5c]/20'
                        }`}
                      >
                        <th className="py-0.5 px-1.5 text-left">Marks</th>
                        <th className="py-0.5 px-1 text-center">Grade</th>
                        <th className="py-0.5 px-1.5 text-right">GP</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/80">
                      {normalizedRules.map((rule) => (
                        <tr key={`${rule.grade}-${rule.minPct}`}>
                          <td className="py-[1.5px] px-1.5 font-mono-num text-slate-700">
                            {num(rule.range)}
                          </td>
                          <td
                            className={`py-[1.5px] px-1 text-center font-bold ${
                              rule.grade === 'F' && !bw ? 'text-rose-700' : 'text-slate-900'
                            }`}
                          >
                            {rule.grade}
                          </td>
                          <td className="py-[1.5px] px-1.5 text-right font-mono-num text-slate-800">
                            {num(rule.point.toFixed(2))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className={`${desk ? 'block' : 'hidden sm:block print:block'} w-[66px] shrink-0`} />
              )}
            </div>
          </div>

          {/* Student Identity Card + Passport Photo (Roll No. & Student ID kept strictly separate) */}
          <div
            className={`flex ${
              desk ? 'flex-row' : 'flex-col-reverse sm:flex-row print:flex-row'
            } items-stretch gap-2.5`}
          >
            <div
              className={`flex-1 rounded-[7px] border px-3 py-2.5 text-[10.5px] space-y-2 ${softBoxClass}`}
            >
              {/* Primary 3-Column Board-Standard Grid */}
              <div
                className={`grid ${
                  desk ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-3 print:grid-cols-3'
                } gap-x-4 gap-y-2 items-start`}
              >
                <div className={desk ? 'col-span-1' : 'col-span-2 sm:col-span-1 print:col-span-1'}>
                  <div className="text-[8.5px] uppercase tracking-wider font-semibold text-slate-500">
                    {tx('Student Name', 'শিক্ষার্থীর নাম')}
                  </div>
                  <div className="font-extrabold text-[12px] text-slate-900 leading-tight mt-0.5">
                    {row.name}
                    {isBn && student?.nameBn ? (
                      <span className="block text-[10.5px] font-semibold text-slate-700">
                        {student.nameBn}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div>
                  <div className="text-[8.5px] uppercase tracking-wider font-semibold text-slate-500">
                    {tx('Roll No.', 'রোল নম্বর')}
                  </div>
                  <div className={`font-mono-num font-extrabold text-[12px] mt-0.5 ${accentText}`}>
                    {num(row.roll)}
                  </div>
                </div>

                <div>
                  <div className="text-[8.5px] uppercase tracking-wider font-semibold text-slate-500">
                    {tx('Student ID', 'শিক্ষার্থীর আইডি')}
                  </div>
                  <div className="font-mono-num font-extrabold text-[11.5px] text-slate-900 mt-0.5">
                    {num(row.studentCode)}
                  </div>
                </div>

                <div>
                  <div className="text-[8.5px] uppercase tracking-wider font-semibold text-slate-500">
                    {tx("Father's Name", 'পিতার নাম')}
                  </div>
                  <div className="font-semibold text-slate-900 leading-tight mt-0.5">
                    {fatherName
                      ? isBn && student?.fatherNameBn
                        ? student.fatherNameBn
                        : fatherName
                      : '—'}
                  </div>
                </div>

                <div>
                  <div className="text-[8.5px] uppercase tracking-wider font-semibold text-slate-500">
                    {tx("Mother's Name", 'মাতার নাম')}
                  </div>
                  <div className="font-semibold text-slate-900 leading-tight mt-0.5">
                    {motherName
                      ? isBn && student?.motherNameBn
                        ? student.motherNameBn
                        : motherName
                      : '—'}
                  </div>
                </div>

                <div>
                  <div className="text-[8.5px] uppercase tracking-wider font-semibold text-slate-500">
                    {tx('Class & Section', 'শ্রেণি ও শাখা')}
                  </div>
                  <div className="font-bold text-slate-900 leading-tight mt-0.5">
                    {resultDoc.className} ({resultDoc.section}) · {resultDoc.department}
                  </div>
                </div>

                <div>
                  <div className="text-[8.5px] uppercase tracking-wider font-semibold text-slate-500">
                    {tx('Group & Shift', 'গ্রুপ ও শিফট')}
                  </div>
                  <div className="font-semibold text-slate-900 leading-tight mt-0.5">
                    {row.group} · {resultDoc.shift}
                  </div>
                </div>

                <div>
                  <div className="text-[8.5px] uppercase tracking-wider font-semibold text-slate-500">
                    {tx('Academic Year / Session', 'শিক্ষাবর্ষ / সেশন')}
                  </div>
                  <div className="font-mono-num font-semibold text-slate-900 leading-tight mt-0.5">
                    {num(student?.session || resultDoc.academicYear)}
                  </div>
                </div>

                <div>
                  <div className="text-[8.5px] uppercase tracking-wider font-semibold text-slate-500">
                    {tx('Date of Birth', 'জন্মতারিখ')}
                  </div>
                  <div className="font-mono-num font-semibold text-slate-900 leading-tight mt-0.5">
                    {student?.dateOfBirth ? formatDob(student.dateOfBirth) : '—'}
                  </div>
                </div>
              </div>

              {/* Optional Extra Student Details Sub-Row */}
              {options.showExtraStudentInfo &&
                (student?.registrationNo ||
                  student?.birthRegNo ||
                  student?.bloodGroup ||
                  student?.religion ||
                  student?.guardianPhone) && (
                  <div
                    className={`pt-1.5 border-t flex flex-wrap items-center gap-x-4 gap-y-1 text-[9.5px] text-slate-700 ${
                      bw ? 'border-black/25' : 'border-slate-200/90'
                    }`}
                  >
                    {student?.registrationNo && (
                      <span>
                        <strong className="text-slate-500 uppercase text-[8.5px] mr-1">
                          {tx('Reg. No:', 'রেজি. নম্বর:')}
                        </strong>
                        <span className="font-mono-num font-semibold">
                          {num(student.registrationNo)}
                        </span>
                      </span>
                    )}
                    {!student?.registrationNo && student?.birthRegNo && (
                      <span>
                        <strong className="text-slate-500 uppercase text-[8.5px] mr-1">
                          {tx('Birth Reg:', 'জন্মনিবন্ধন:')}
                        </strong>
                        <span className="font-mono-num font-semibold">
                          {num(student.birthRegNo)}
                        </span>
                      </span>
                    )}
                    {student?.bloodGroup && (
                      <span>
                        <strong className="text-slate-500 uppercase text-[8.5px] mr-1">
                          {tx('Blood:', 'রক্তের গ্রুপ:')}
                        </strong>
                        <span className={`font-bold ${bw ? 'text-black' : 'text-rose-700'}`}>
                          {student.bloodGroup}
                        </span>
                      </span>
                    )}
                    {student?.religion && (
                      <span>
                        <strong className="text-slate-500 uppercase text-[8.5px] mr-1">
                          {tx('Religion:', 'ধর্ম:')}
                        </strong>
                        <span className="font-semibold">{student.religion}</span>
                      </span>
                    )}
                    {student?.guardianPhone && (
                      <span>
                        <strong className="text-slate-500 uppercase text-[8.5px] mr-1">
                          {tx('Guardian:', 'অভিভাবক:')}
                        </strong>
                        <span className="font-mono-num font-semibold">
                          {num(student.guardianPhone)}
                        </span>
                      </span>
                    )}
                  </div>
                )}
            </div>

            {options.showPhoto && (
              <div
                className={`shrink-0 ${
                  desk ? 'self-stretch' : 'self-center sm:self-stretch print:self-stretch'
                } flex items-center justify-center`}
              >
                <div
                  className={`w-[82px] h-[100px] rounded-[6px] border-2 bg-white overflow-hidden flex items-center justify-center ${
                    bw ? 'border-black/70' : 'border-[#0f4c5c]/35'
                  }`}
                >
                  {student?.photoUrl && !photoFailed ? (
                    <img
                      src={student.photoUrl}
                      alt={row.name}
                      loading="eager"
                      decoding="sync"
                      onError={() => setPhotoFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="text-center px-1">
                      <div
                        className={`w-9 h-9 rounded-full font-bold text-xs flex items-center justify-center mx-auto ${
                          bw ? 'bg-neutral-100 text-black border border-black/40' : 'bg-[#edf6f8] text-[#0f4c5c]'
                        }`}
                      >
                        {initials}
                      </div>
                      <div className="text-[8px] font-semibold text-slate-400 uppercase mt-1">
                        Photo
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Marks Table */}
          <div
            className={`${desk ? 'overflow-visible' : 'overflow-x-auto print:overflow-visible'} rounded-[7px] border ${
              bw ? 'border-black' : 'border-[#0f4c5c]/40'
            }`}
          >
            <table className="w-full border-collapse text-[10.5px]">
              <thead>
                <tr className={`font-bold ${theadClass}`}>
                  <th className={`py-1.5 px-2 text-left w-[48px] ${theadCellBorder}`}>
                    {tx('Code', 'কোড')}
                  </th>
                  <th className={`py-1.5 px-2 text-left ${theadCellBorder}`}>
                    {tx('Subject Name', 'বিষয়ের নাম')}
                  </th>
                  <th className={`py-1.5 px-1.5 text-center w-[40px] ${theadCellBorder}`}>
                    {tx('Full', 'পূর্ণ')}
                  </th>
                  <th className={`py-1.5 px-1.5 text-center w-[44px] ${theadCellBorder}`}>
                    {tx('WR', 'লিখিত')}
                  </th>
                  <th className={`py-1.5 px-1.5 text-center w-[42px] ${theadCellBorder}`}>
                    {tx('MCQ', 'নৈর্ব.')}
                  </th>
                  <th className={`py-1.5 px-1.5 text-center w-[40px] ${theadCellBorder}`}>
                    {tx('PR', 'ব্যব.')}
                  </th>
                  {showCtColumn && (
                    <th className={`py-1.5 px-1.5 text-center w-[36px] ${theadCellBorder}`}>
                      {tx('CT', 'সিটি')}
                    </th>
                  )}
                  <th className={`py-1.5 px-1.5 text-center w-[48px] ${theadCellBorder}`}>
                    {tx('Total', 'মোট')}
                  </th>
                  {options.showHighest && (
                    <th className={`py-1.5 px-1.5 text-center w-[50px] ${theadCellBorder}`}>
                      {tx('High', 'সর্বোচ্চ')}
                    </th>
                  )}
                  <th className={`py-1.5 px-1.5 text-center w-[46px] ${theadCellBorder}`}>
                    {tx('Grade', 'গ্রেড')}
                  </th>
                  <th className={`py-1.5 px-1.5 text-center w-[44px] ${hasAnyCombined ? theadCellBorder : ''}`}>
                    {tx('GP', 'জিপি')}
                  </th>
                  {hasAnyCombined && (
                    <th className="py-1.5 px-1.5 text-center w-[76px]">
                      {tx('Combined', 'যৌথ')}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {displayRows.map((item, idx) => {
                  const { col, sub, combined, paperIndex } = item;
                  const isOpt = Boolean(
                    sub.fourthSubject || col.subjectType === 'Optional (4th)'
                  );
                  const isFailedOrAbsent = sub.absent || !sub.passed;
                  const showPr =
                    analytics.hasPracticalBySub[col.subjectId] || (sub.practical || 0) > 0;
                  const showCt =
                    analytics.hasCtBySub[col.subjectId] || sub.ctMark !== undefined;
                  const highest = analytics.highestBySub[col.subjectId] ?? 0;

                  return (
                    <tr
                      key={col.subjectId}
                      className={
                        isFailedOrAbsent
                          ? bw
                            ? 'bg-neutral-100'
                            : 'bg-rose-50/85'
                          : idx % 2 === 1
                            ? bw
                              ? 'bg-neutral-50'
                              : 'bg-[#f4f8f9]'
                            : 'bg-white'
                      }
                    >
                      <td className="py-1.5 px-2 font-mono-num text-slate-600 border-r border-slate-200">
                        {num(col.subjectCode)}
                      </td>
                      <td className="py-1.5 px-2 font-semibold text-slate-900 border-r border-slate-200/80">
                        <span>{col.subjectName}</span>
                        {isOpt && (
                          <span
                            className={`ml-1 inline-block text-[8.5px] font-bold px-1 py-[1px] rounded border align-middle ${
                              bw
                                ? 'bg-white text-black border-black'
                                : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            }`}
                          >
                            {tx('Optional', '৪র্থ')}
                          </span>
                        )}
                        {sub.graceApplied ? (
                          <span className="ml-1 inline-block text-[8.5px] font-bold px-1 py-[1px] rounded bg-amber-50 text-amber-800 border border-amber-200 align-middle">
                            +{num(sub.graceApplied)}G
                          </span>
                        ) : null}
                      </td>
                      <td className="py-1.5 px-1.5 text-center font-mono-num text-slate-600 border-r border-slate-200/80">
                        {num(sub.fullMarks || col.fullMarks)}
                      </td>
                      <td className="py-1.5 px-1.5 text-center font-mono-num border-r border-slate-200/80">
                        {sub.absent ? (
                          <span className={`text-[9.5px] font-bold ${bw ? 'text-black underline' : 'text-rose-700'}`}>
                            AB
                          </span>
                        ) : (
                          num(sub.written)
                        )}
                      </td>
                      <td className="py-1.5 px-1.5 text-center font-mono-num border-r border-slate-200/80">
                        {sub.absent ? (
                          <span className={`text-[9.5px] font-bold ${bw ? 'text-black underline' : 'text-rose-700'}`}>
                            AB
                          </span>
                        ) : (
                          num(sub.mcq)
                        )}
                      </td>
                      <td className="py-1.5 px-1.5 text-center font-mono-num text-slate-600 border-r border-slate-200">
                        {sub.absent ? '—' : showPr ? num(sub.practical) : '—'}
                      </td>
                      {showCtColumn && (
                        <td className="py-1.5 px-1.5 text-center font-mono-num text-slate-600 border-r border-slate-200">
                          {sub.absent ? '—' : showCt ? num(sub.ctMark ?? '—') : '—'}
                        </td>
                      )}
                      <td
                        className={`py-1.5 px-1.5 text-center font-mono-num font-extrabold border-r border-slate-200/80 ${
                          isFailedOrAbsent && !bw ? 'text-rose-700' : 'text-slate-900'
                        }`}
                      >
                        {sub.absent ? 'AB' : num(sub.total)}
                      </td>
                      {options.showHighest && (
                        <td className={`py-1.5 px-1.5 text-center font-mono-num font-semibold border-r border-slate-200/80 ${accentText}`}>
                          {highest > 0 ? num(highest) : '—'}
                        </td>
                      )}
                      <td className="py-1.5 px-1.5 text-center border-r border-slate-200/80">
                        <span
                          className={`inline-block min-w-[24px] text-[10px] font-extrabold px-1 py-[1px] rounded ${
                            isFailedOrAbsent
                              ? bw
                                ? 'border border-black font-black text-black bg-white'
                                : 'bg-rose-600 text-white'
                              : bw
                                ? 'text-black'
                                : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          {sub.absent ? 'AB' : sub.grade}
                        </span>
                      </td>
                      <td
                        className={`py-1.5 px-1.5 text-center font-mono-num font-bold ${
                          hasAnyCombined ? 'border-r border-slate-200/80' : ''
                        } ${isFailedOrAbsent && !bw ? 'text-rose-700' : 'text-slate-900'}`}
                      >
                        {num(sub.gpa.toFixed(2))}
                      </td>

                      {hasAnyCombined && combined && paperIndex === 0 && (
                        <td
                          rowSpan={2}
                          className={`py-1.5 px-1.5 text-center font-mono-num border-l ${
                            bw ? 'bg-neutral-50 border-black/40 text-black' : 'bg-[#f4fbf9] border-[#0f4c5c]/25'
                          }`}
                        >
                          <div className="font-extrabold text-[10.5px]">
                            {combined.absentAll ? 'AB' : `${num(combined.total)}/${num(combined.fullMarks)}`}
                          </div>
                          <div
                            className={`text-[9.5px] font-bold ${
                              combined.passed || bw ? 'text-emerald-800' : 'text-rose-700'
                            }`}
                          >
                            {combined.grade} ({num(combined.gpa.toFixed(2))})
                          </div>
                        </td>
                      )}
                      {hasAnyCombined && !combined && (
                        <td className="py-1.5 px-1.5 text-center text-slate-300">—</td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr
                  className={`border-t-2 font-extrabold ${
                    bw
                      ? 'bg-neutral-100 border-black text-black'
                      : 'bg-[#edf6f8] border-[#0f4c5c]/40 text-[#0f2f38]'
                  }`}
                >
                  <td colSpan={2} className="py-1.5 px-2 text-left border-r border-slate-200">
                    {tx('Grand Total & Result', 'সর্বমোট নম্বর ও ফলাফল')}
                    <span className={`ml-1.5 font-mono-num text-[10px] font-bold ${accentText}`}>
                      ({num(analytics.totalPct.toFixed(2))}%)
                    </span>
                  </td>
                  <td className="py-1.5 px-1.5 text-center font-mono-num border-r border-slate-200">
                    {num(row.totalFull)}
                  </td>
                  <td
                    colSpan={showCtColumn ? 4 : 3}
                    className="py-1.5 px-1.5 text-center text-[9.5px] font-semibold text-slate-600 border-r border-slate-200"
                  >
                    {analytics.hasOptional
                      ? tx('Incl. optional subject', 'ঐচ্ছিক বিষয়সহ')
                      : `${num(rawSubjectRows.length)} ${tx('Subjects', 'টি বিষয়')}`}
                  </td>
                  <td className="py-1.5 px-1.5 text-center font-mono-num text-[11.5px] border-r border-slate-200">
                    {num(row.totalObtained)}
                  </td>
                  {options.showHighest && (
                    <td className={`py-1.5 px-1.5 text-center font-mono-num text-[10px] border-r border-slate-200 ${accentText}`}>
                      {num(resultDoc.summary.highestTotal)}
                    </td>
                  )}
                  <td
                    className={`py-1.5 px-1.5 text-center border-r border-slate-200 ${
                      bw ? 'text-black' : row.passed ? 'text-emerald-800' : 'text-rose-700'
                    }`}
                  >
                    {row.letterGrade}
                  </td>
                  <td
                    className={`py-1.5 px-1.5 text-center font-mono-num ${
                      hasAnyCombined ? 'border-r border-slate-200' : ''
                    } ${bw ? 'text-black' : row.passed ? 'text-[#0f4c5c]' : 'text-rose-700'}`}
                  >
                    {num(row.gpa.toFixed(2))}
                  </td>
                  {hasAnyCombined && (
                    <td className="py-1.5 px-1.5 text-center text-[9.5px] text-slate-500">—</td>
                  )}
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Total Marks in Words */}
          {options.showInWords && (
            <div
              className={`rounded-[6px] border px-2.5 py-1 text-[10px] flex flex-wrap items-center gap-1.5 ${softBoxClass}`}
            >
              <span className={`font-bold ${accentText}`}>
                {tx('Total Obtained in Words:', 'মোট প্রাপ্ত নম্বর (কথায়):')}
              </span>
              <span className="font-semibold text-slate-900">
                {numberToWordsEn(row.totalObtained)}
              </span>
            </div>
          )}

          {/* Failed / Absent Subjects Callout */}
          {(analytics.failedNames.length > 0 || analytics.absentNames.length > 0) && (
            <div
              className={`rounded-[7px] border px-2.5 py-1.5 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[10.5px] ${
                bw ? 'border-black bg-white text-black' : 'border-rose-200 bg-rose-50/80 text-rose-800'
              }`}
            >
              {analytics.failedNames.length > 0 && (
                <div className="flex items-center gap-1 font-semibold">
                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {tx(
                      `Failed in ${analytics.failedNames.length} subject(s):`,
                      `অকৃতকার্য বিষয় (${num(analytics.failedNames.length)}টি):`
                    )}{' '}
                    <strong>{analytics.failedNames.join(', ')}</strong>
                  </span>
                </div>
              )}
              {analytics.absentNames.length > 0 && (
                <div className="flex items-center gap-1 font-semibold">
                  <span>
                    {tx(
                      `Absent in ${analytics.absentNames.length} subject(s):`,
                      `অনুপস্থিত বিষয় (${num(analytics.absentNames.length)}টি):`
                    )}{' '}
                    <strong>{analytics.absentNames.join(', ')}</strong>
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Summary KPI Strip */}
          <div
            className={`grid ${
              desk ? 'grid-cols-5' : 'grid-cols-2 sm:grid-cols-5 print:grid-cols-5'
            } gap-1.5`}
          >
            <div className={`p-2 rounded-[7px] border text-center ${softBoxClass}`}>
              <div className="text-[8.5px] font-semibold uppercase tracking-wide text-slate-500">
                {tx('Marks Obtained', 'প্রাপ্ত নম্বর')}
              </div>
              <div className="text-[12px] font-extrabold font-mono-num text-slate-900 mt-0.5">
                {num(row.totalObtained)} / {num(row.totalFull)}
              </div>
              <div className={`text-[9.5px] font-bold font-mono-num ${accentText}`}>
                {num(analytics.totalPct.toFixed(2))}%
              </div>
            </div>

            <div className={`p-2 rounded-[7px] border text-center ${softBoxClass}`}>
              <div className="text-[8.5px] font-semibold uppercase tracking-wide text-slate-500">
                {resultDoc.gradingScale === 'cgpa4' ? 'Final CGPA' : 'Final GPA'}
              </div>
              <div
                className={`text-[14px] font-extrabold font-mono-num mt-0.5 leading-tight ${
                  bw ? 'text-black' : row.passed ? 'text-[#0f4c5c]' : 'text-rose-700'
                }`}
              >
                {num(row.gpa.toFixed(2))}
              </div>
              {analytics.gpaWithoutOptional !== null && (
                <div className="text-[8.5px] font-semibold text-slate-500 font-mono-num">
                  W/O 4th: {num(analytics.gpaWithoutOptional.toFixed(2))}
                </div>
              )}
            </div>

            <div className={`p-2 rounded-[7px] border text-center ${softBoxClass}`}>
              <div className="text-[8.5px] font-semibold uppercase tracking-wide text-slate-500">
                {tx('Overall Grade', 'সামগ্রিক গ্রেড')}
              </div>
              <div
                className={`text-[14px] font-extrabold mt-0.5 leading-tight ${
                  bw ? 'text-black' : row.passed ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {row.letterGrade}
              </div>
            </div>

            <div className={`p-2 rounded-[7px] border text-center ${softBoxClass}`}>
              <div className="text-[8.5px] font-semibold uppercase tracking-wide text-slate-500">
                {tx('Merit Position', 'মেধাক্রম')}
              </div>
              <div className="text-[12px] font-extrabold font-mono-num text-slate-900 mt-0.5">
                {row.meritPosition > 0 ? num(getOrdinal(row.meritPosition)) : '—'}
              </div>
              <div className="text-[8.5px] font-semibold text-slate-500 font-mono-num">
                {tx('of', 'মোট')} {num(resultDoc.rows.length)} {tx('students', 'জন')}
              </div>
            </div>

            <div
              className={`${desk ? 'col-span-1' : 'col-span-2 sm:col-span-1 print:col-span-1'} p-2 rounded-[7px] border text-center ${
                bw
                  ? 'border-black bg-white'
                  : row.passed
                    ? 'border-emerald-300 bg-emerald-50/80'
                    : 'border-rose-300 bg-rose-50/80'
              }`}
            >
              <div className="text-[8.5px] font-semibold uppercase tracking-wide text-slate-600">
                {tx('Final Status', 'ফলাফল')}
              </div>
              <div
                className={`text-[12px] font-extrabold mt-0.5 inline-flex items-center gap-1 ${
                  bw ? 'text-black' : row.passed ? 'text-emerald-800' : 'text-rose-700'
                }`}
              >
                {row.passed ? (
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                ) : (
                  <XCircle className="w-3 h-3 shrink-0" />
                )}
                <span>{row.passed ? tx('PASSED', 'উত্তীর্ণ') : tx('FAILED', 'অনুত্তীর্ণ')}</span>
              </div>
              {options.showPromotion && promotionLabel && (
                <div className="text-[8.5px] font-bold text-slate-700 leading-tight mt-0.5">
                  {promotionLabel}
                </div>
              )}
            </div>
          </div>

          {/* Attendance, Co-curricular, Conduct & Previous Term Comparison */}
          {(row.presentDays !== undefined ||
            row.attendanceScore !== undefined ||
            row.cocurricularScore !== undefined ||
            Boolean(conduct) ||
            prevDelta) && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 text-[10px] border rounded-[7px] px-2.5 py-1.5 text-slate-700 ${softBoxClass}`}
            >
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-0.5">
                {row.presentDays !== undefined && (
                  <span>
                    <strong>{tx('Attendance', 'উপস্থিতি')}:</strong>{' '}
                    <span className="font-mono-num">
                      {num(row.presentDays)}
                      {row.workingDays
                        ? ` / ${num(row.workingDays)} (${num(Math.round((row.presentDays / Math.max(1, row.workingDays)) * 100))}%)`
                        : ''}
                    </span>
                  </span>
                )}
                {row.attendanceScore !== undefined && (
                  <span>
                    <strong>{tx('Att. Mark', 'উপস্থিতি নম্বর')}:</strong>{' '}
                    <span className="font-mono-num">{num(row.attendanceScore)}</span>
                  </span>
                )}
                {row.cocurricularScore !== undefined && (
                  <span>
                    <strong>{tx('Co-Curricular', 'সহ-শিক্ষা')}:</strong>{' '}
                    <span className="font-mono-num">{num(row.cocurricularScore)}</span>
                  </span>
                )}
                {conduct && (
                  <span>
                    <strong>{tx('Conduct', 'আচরণ')}:</strong> {conduct}
                  </span>
                )}
              </div>

              {prevDelta && (
                <div className="inline-flex items-center gap-1 font-semibold text-slate-800">
                  <span className="text-slate-500">
                    {prevDelta.examTitle}: {num(prevDelta.prev.totalObtained)} ({num(prevDelta.prev.gpa.toFixed(2))})
                  </span>
                  <span>→</span>
                  <span
                    className={`inline-flex items-center gap-0.5 font-mono-num font-bold ${
                      bw
                        ? 'text-black'
                        : prevDelta.gpaDiff >= 0
                          ? 'text-emerald-700'
                          : 'text-rose-700'
                    }`}
                  >
                    {prevDelta.gpaDiff >= 0 ? (
                      <TrendingUp className="w-3 h-3" />
                    ) : (
                      <TrendingDown className="w-3 h-3" />
                    )}
                    {prevDelta.totalDiff >= 0 ? `+${num(prevDelta.totalDiff)}` : num(prevDelta.totalDiff)}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Optional Subject-wise Performance Mini Chart */}
          {options.showChart && rawSubjectRows.length > 0 && (
            <div className={`rounded-[7px] border bg-white p-2 ${bw ? 'border-black/50' : 'border-slate-200'}`}>
              <div className="flex items-center justify-between mb-1">
                <span className={`text-[9.5px] font-bold uppercase tracking-wider ${accentText}`}>
                  {tx('Subject Performance vs Class Highest (%)', 'বিষয়ভিত্তিক দক্ষতা ও সর্বোচ্চ নম্বর (%)')}
                </span>
                <div className="flex items-center gap-2.5 text-[9px] font-semibold text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <span className={`w-2 h-2 rounded-xs ${bw ? 'bg-black' : 'bg-[#0f8f7f]'}`} />
                    {tx('Student', 'শিক্ষার্থী')}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-xs bg-slate-300" />
                    {tx('Highest', 'সর্বোচ্চ')}
                  </span>
                </div>
              </div>
              <div className="space-y-1">
                {rawSubjectRows.map(({ col, sub }) => {
                  const full = Math.max(1, sub.fullMarks || col.fullMarks || 100);
                  const stuPct = sub.absent ? 0 : Math.min(100, Math.round((sub.total / full) * 100));
                  const highPct = Math.min(
                    100,
                    Math.round(((analytics.highestBySub[col.subjectId] || 0) / full) * 100)
                  );
                  return (
                    <div
                      key={col.subjectId}
                      className="grid grid-cols-[105px_1fr_36px] items-center gap-2 text-[9px]"
                    >
                      <span className="truncate font-semibold text-slate-700">{col.subjectName}</span>
                      <div className="relative h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="absolute inset-y-0 left-0 rounded-full bg-slate-300/80"
                          style={{ width: `${highPct}%` }}
                        />
                        <div
                          className={`absolute inset-y-0 left-0 rounded-full ${
                            bw ? 'bg-black' : sub.absent || !sub.passed ? 'bg-rose-500' : 'bg-[#0f8f7f]'
                          }`}
                          style={{ width: `${stuPct}%` }}
                        />
                      </div>
                      <span className="text-right font-mono-num font-bold text-slate-700">
                        {sub.absent ? 'AB' : `${num(stuPct)}%`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Teacher's Remark Box */}
          <div className={`rounded-[7px] border px-2.5 py-1.5 flex items-start gap-1.5 text-[10.5px] ${softBoxClass}`}>
            <span className={`font-bold shrink-0 ${accentText}`}>
              {tx("Class Teacher's Remarks:", 'শ্রেণি শিক্ষকের মন্তব্য:')}
            </span>
            <span className="text-slate-800 italic leading-snug">{remarkText}</span>
          </div>

          {/* Footer: QR + Verification Seal + 3 Signatures */}
          <div className="pt-2 grid grid-cols-12 gap-3 items-end">
            <div className={desk ? 'col-span-6' : 'col-span-12 sm:col-span-6 print:col-span-6'}>
              {(options.showVerification || options.showQr) && (
                <div
                  className={`flex items-center gap-2.5 rounded-[7px] border px-2.5 py-2 ${
                    bw ? 'border-black bg-white' : 'border-[#0f4c5c]/30 bg-[#f4fafb]'
                  }`}
                >
                  {options.showQr && qrSvg && (
                    <div className="shrink-0 bg-white p-0.5 rounded border border-slate-200">
                      <svg
                        viewBox={qrSvg.viewBox}
                        className="w-[54px] h-[54px] block"
                        role="img"
                        aria-label="Scan to verify transcript"
                        shapeRendering="crispEdges"
                      >
                        <rect width="100%" height="100%" fill="#ffffff" />
                        <path d={qrSvg.path} fill="#000000" />
                      </svg>
                    </div>
                  )}

                  {options.showVerification && (
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {assets?.officialSealUrl ? (
                        <img
                          src={assets.officialSealUrl}
                          alt="Official Seal"
                          className="w-[44px] h-[44px] object-contain shrink-0 opacity-90"
                        />
                      ) : !options.showQr ? (
                        <svg
                          viewBox="0 0 80 80"
                          className={`w-[44px] h-[44px] shrink-0 ${accentText}`}
                          aria-hidden="true"
                        >
                          <circle cx="40" cy="40" r="36" fill="none" stroke="currentColor" strokeWidth="2.5" />
                          <circle
                            cx="40"
                            cy="40"
                            r="30"
                            fill="none"
                            stroke={bw ? '#000000' : '#b48a3e'}
                            strokeWidth="1.2"
                            strokeDasharray="3 2"
                          />
                          <text x="40" y="34" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="currentColor">
                            VERIFIED
                          </text>
                          <text x="40" y="46" textAnchor="middle" fontSize="8.5" fontWeight="800" fill={bw ? '#000000' : '#b48a3e'}>
                            {institute.code ? institute.code.slice(0, 7) : 'OFFICIAL'}
                          </text>
                          <text x="40" y="56" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="currentColor">
                            {resultDoc.academicYear}
                          </text>
                        </svg>
                      ) : null}

                      <div className="min-w-0 flex-1 text-[8.5px] leading-snug text-slate-600 space-y-[2px]">
                        <div className={`flex items-center gap-1 font-bold text-[9px] ${accentText}`}>
                          <ShieldCheck className="w-3 h-3 shrink-0" />
                          <span className="whitespace-nowrap">
                            {resultDoc.published
                              ? tx('Verified Transcript', 'যাচাইকৃত ট্রান্সক্রিপ্ট')
                              : tx('Draft Preview', 'খসড়া প্রিভিউ')}
                          </span>
                        </div>
                        <div className="font-mono-num whitespace-nowrap text-[8px]">
                          <strong>SL:</strong> {serialNo}
                        </div>
                        <div className="font-mono-num whitespace-nowrap text-[8px]">
                          <strong>Code:</strong> {verificationCode}
                        </div>
                        <div className="text-[8px]">
                          <strong>Issued:</strong> {num(issueDate)}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 3 Signatures with optional uploaded PNG signatures */}
            <div
              className={`${
                desk ? 'col-span-6 pt-0' : 'col-span-12 sm:col-span-6 print:col-span-6 pt-2 sm:pt-0'
              } grid grid-cols-3 gap-2 text-center text-[9px] text-slate-700 pb-0.5`}
            >
              <div className="flex flex-col items-center justify-end">
                <div className="h-[34px] flex items-end justify-center mb-0.5">
                  {assets?.teacherSignUrl && (
                    <img
                      src={assets.teacherSignUrl}
                      alt="Class Teacher Signature"
                      className="max-h-[32px] max-w-full object-contain"
                    />
                  )}
                </div>
                <div className="w-full border-t border-slate-500 pt-1">
                  <div className="font-bold text-slate-900 leading-tight">
                    {tx('Class Teacher', 'শ্রেণি শিক্ষক')}
                  </div>
                  <div className="text-[8px] text-slate-500">
                    {tx('Signature & Date', 'স্বাক্ষর ও তারিখ')}
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-center justify-end">
                <div className="h-[34px] flex items-end justify-center mb-0.5">
                  {assets?.controllerSignUrl && (
                    <img
                      src={assets.controllerSignUrl}
                      alt="Controller Signature"
                      className="max-h-[32px] max-w-full object-contain"
                    />
                  )}
                </div>
                <div className="w-full border-t border-slate-500 pt-1">
                  <div className="font-bold text-slate-900 leading-tight">
                    {tx('Controller of Exams', 'পরীক্ষা নিয়ন্ত্রক')}
                  </div>
                  <div className="text-[8px] text-slate-500">
                    {tx('Signature & Seal', 'স্বাক্ষর ও সিল')}
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-center justify-end">
                <div className="h-[34px] flex items-end justify-center mb-0.5">
                  {assets?.principalSignUrl && (
                    <img
                      src={assets.principalSignUrl}
                      alt="Principal Signature"
                      className="max-h-[32px] max-w-full object-contain"
                    />
                  )}
                </div>
                <div className="w-full border-t border-slate-500 pt-1">
                  <div className="font-bold text-slate-900 leading-tight">
                    {tx('Principal / Head', 'অধ্যক্ষ / প্রধান শিক্ষক')}
                  </div>
                  <div className="text-[8px] text-slate-500 truncate">
                    {institute.principalName || tx('Signature & Seal', 'স্বাক্ষর ও সিল')}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Micro Authenticity Footer */}
          <div
            className={`pt-2 border-t text-center text-[7.5px] tracking-wide ${
              bw ? 'border-black/30 text-neutral-700' : 'border-slate-200 text-slate-400'
            }`}
          >
            {tx(
              'Computer-generated official academic transcript · Scan the QR code above to verify authenticity',
              'কম্পিউটার জেনারেটেড অফিসিয়াল একাডেমিক ট্রান্সক্রিপ্ট · সত্যতা যাচাই করতে উপরের QR কোডটি স্ক্যান করুন'
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
