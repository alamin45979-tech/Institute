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
  computeCombinedOverallSummary,
  computeHighestCombinedByGroup,
  computePublicTranscriptToken,
  computeTranscriptVerificationCode,
  formatClassShiftLabel,
  formatDateLocalized,
  getOrdinalLocalized,
  localizeClassName,
  localizeConduct,
  localizeDigits,
  localizeExamTitle,
  localizeSubjectName,
  numberToWordsBn,
  numberToWordsEn,
  type ConductRating,
  type TranscriptAssets,
} from '../lib/transcriptUtils';
import type { PublicTranscriptStatsOverride } from '../lib/publicTranscripts';

export type TranscriptTemplate =
  | 'classic'
  | 'modern'
  | 'royal'
  | 'emerald'
  | 'minimal'
  | 'center';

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
  transcriptLang: 'en' | 'bn';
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
  statsOverride?: PublicTranscriptStatsOverride;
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
  statsOverride,
}) => {
  const { lang } = useLanguage();
  const isBn = (options.transcriptLang || lang) === 'bn';
  const tx = (en: string, bn: string) => (isBn ? bn : en);
  const tpl: TranscriptTemplate = options.template || 'classic';
  const isCenterLogo = tpl === 'center';
  const hasOrnateFrame =
    tpl === 'classic' || tpl === 'royal' || tpl === 'emerald' || tpl === 'center';
  const useSerifHeading =
    tpl === 'classic' || tpl === 'royal' || tpl === 'emerald' || tpl === 'center';
  const bw = options.bwMode || tpl === 'minimal';
  const desk = forceDesktopLayout;
  const num = (v: string | number) => localizeDigits(v, options.bnDigits || isBn);
  const [photoFailed, setPhotoFailed] = useState(false);

  useEffect(() => {
    setPhotoFailed(false);
  }, [student?.photoUrl]);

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
      if (statsOverride) {
        highestBySub[col.subjectId] = statsOverride.highestBySub[col.subjectId] ?? 0;
        hasPracticalBySub[col.subjectId] = Boolean(
          statsOverride.hasPracticalBySub[col.subjectId]
        );
        hasCtBySub[col.subjectId] = Boolean(statsOverride.hasCtBySub[col.subjectId]);
        continue;
      }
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
  }, [resultDoc, row, statsOverride]);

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

  const highestCombinedByGroup = useMemo(
    () =>
      hasAnyCombined
        ? statsOverride?.highestCombinedByGroup || computeHighestCombinedByGroup(resultDoc)
        : {},
    [hasAnyCombined, resultDoc, statsOverride]
  );

  const totalStudentsCount = statsOverride?.totalStudents ?? resultDoc.rows.length;

  const combinedSummary = useMemo(
    () =>
      hasAnyCombined
        ? computeCombinedOverallSummary(displayRows, rawRules, resultDoc.gradingScale)
        : null,
    [hasAnyCombined, displayRows, rawRules, resultDoc.gradingScale]
  );

  const effectivePassed = combinedSummary ? combinedSummary.passed : row.passed;
  const effectiveGpa = combinedSummary ? combinedSummary.gpa : row.gpa;
  const effectiveLetterGrade = combinedSummary ? combinedSummary.letterGrade : row.letterGrade;
  const effectiveGpaWithoutOptional = combinedSummary
    ? combinedSummary.gpaWithoutOptional
    : analytics.gpaWithoutOptional;
  const effectiveFailedNames = combinedSummary ? combinedSummary.failedNames : analytics.failedNames;
  const effectiveAbsentNames = combinedSummary ? combinedSummary.absentNames : analytics.absentNames;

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

  const publicToken = useMemo(
    () =>
      computePublicTranscriptToken(
        institute.id,
        resultDoc.resultId,
        row.studentId,
        verificationCode
      ),
    [institute.id, resultDoc.resultId, row.studentId, verificationCode]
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
        gpa: effectiveGpa,
        grade: effectiveLetterGrade,
        passed: effectivePassed,
        verifyCode: verificationCode,
        publicToken,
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
    effectiveGpa,
    effectiveLetterGrade,
    effectivePassed,
    verificationCode,
    publicToken,
  ]);

  const promotionLabel = useMemo(() => {
    if (!options.showPromotion) return null;
    if (!effectivePassed) {
      return isBn ? 'উত্তীর্ণ নয় (অনুত্তীর্ণ)' : 'Not Promoted';
    }
    if (classOrder && classOrder.length > 0) {
      const idx = classOrder.findIndex(
        (c) => c.trim().toLowerCase() === resultDoc.className.trim().toLowerCase()
      );
      if (idx >= 0 && idx < classOrder.length - 1) {
        const nextClass = classOrder[idx + 1];
        return isBn
          ? `${localizeClassName(nextClass, true)} শ্রেণিতে উত্তীর্ণ`
          : `Promoted to ${nextClass}`;
      }
    }
    return isBn ? 'পরবর্তী শ্রেণিতে উত্তীর্ণ' : 'Promoted';
  }, [options.showPromotion, effectivePassed, classOrder, resultDoc.className, isBn]);

  const localizedFailedNames = useMemo(
    () => effectiveFailedNames.map((n) => localizeSubjectName(n, isBn)),
    [effectiveFailedNames, isBn]
  );
  const localizedAbsentNames = useMemo(
    () => effectiveAbsentNames.map((n) => localizeSubjectName(n, isBn)),
    [effectiveAbsentNames, isBn]
  );

  const remarkText =
    options.customRemark.trim() ||
    buildAutoRemark(
      { ...row, passed: effectivePassed, gpa: effectiveGpa, letterGrade: effectiveLetterGrade },
      localizedFailedNames,
      localizedAbsentNames,
      isBn
    );

  const issueDate = formatDateLocalized(new Date(), isBn, options.bnDigits || isBn);
  const fatherName = student?.fatherName?.trim() || '';
  const motherName = student?.motherName?.trim() || '';
  const mobileNumber = student?.guardianPhone?.trim() || '';
  const initials = (row.name || 'S')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  const scaleTitle =
    resultDoc.gradingScale === 'cgpa4'
      ? tx('CGPA 4.00', 'সিজিপিএ ৪.০০')
      : tx('GPA 5.00', 'জিপিএ ৫.০০');
  const localizedExamTitle = localizeExamTitle(resultDoc.examTitle, isBn);
  const classShiftLabel = formatClassShiftLabel(
    resultDoc.className,
    resultDoc.shift,
    resultDoc.section,
    row.group,
    isBn
  );
  const hasSpecificGroup = (() => {
    const g = (row.group || '').trim().toLowerCase();
    return Boolean(g) && g !== 'common' && g !== 'general' && g !== 'n/a' && g !== '-';
  })();
  const instituteHeading = isBn && institute.nameBn ? institute.nameBn : institute.name;
  const instituteAddress =
    isBn && assets?.addressBn?.trim() ? assets.addressBn.trim() : institute.address;
  const principalDisplayName =
    isBn && assets?.principalNameBn?.trim()
      ? assets.principalNameBn.trim()
      : institute.principalName;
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
    const gpaDiff = Number((effectiveGpa - previousTerm.row.gpa).toFixed(2));
    return {
      examTitle: localizeExamTitle(previousTerm.examTitle, isBn),
      prev: previousTerm.row,
      totalDiff,
      gpaDiff,
    };
  }, [options.showPrevComparison, previousTerm, row, effectiveGpa, isBn]);

  // 5-template cohesive color tokens (bwMode turns any template crisp grayscale; 'minimal' is built ink-saver by default)
  const theme = (() => {
    if (bw) {
      return {
        accentText: 'text-black',
        titleText: 'text-black',
        outerBorder: tpl === 'minimal' ? 'border-2 border-neutral-800' : 'border-[3px] border-double border-black',
        innerBorder: 'border border-black/50',
        cornerColor: 'border-black',
        headerDivider: 'border-b-2 border-black',
        logoBorder: 'border-black',
        logoFallbackBg: 'bg-white text-black border-black',
        hairlineColor: 'bg-black/45',
        bannerClass: 'border border-black bg-white text-black',
        bannerIcon: 'text-black',
        scaleBorder: 'border-black',
        scaleHeader: 'bg-neutral-100 text-black border-b border-black',
        scaleSubHead: 'bg-white text-black border-black/40',
        photoBorder: 'border-black/75',
        photoFallback: 'bg-neutral-100 text-black border border-black/40',
        tableBorder: 'border-black',
        theadClass: 'bg-neutral-100 text-black border-b-2 border-black',
        theadCellBorder: 'border-r border-black/30',
        zebraBg: 'bg-neutral-50/70',
        tfootClass: 'bg-neutral-100 border-black text-black',
        softBoxClass: 'bg-white border-black/45',
        watermarkColor: 'border-black text-black',
        chartBar: 'bg-black',
        qrBorder: 'border-black bg-white',
        topBarStyle: undefined as string | undefined,
      };
    }
    if (tpl === 'royal') {
      return {
        accentText: 'text-[#14213d]',
        titleText: 'text-[#101935]',
        outerBorder: 'border-[3px] border-double border-[#14213d]',
        innerBorder: 'border border-[#c59b38]',
        cornerColor: 'border-[#c59b38]',
        headerDivider: 'border-b-2 border-[#c59b38]/65',
        logoBorder: 'border-[#c59b38]/60',
        logoFallbackBg: 'bg-[#14213d] text-[#f5df98] border-[#c59b38]',
        hairlineColor: 'bg-[#c59b38]/75',
        bannerClass: 'bg-[#14213d] text-[#fdf6e2] border border-[#c59b38]/70',
        bannerIcon: 'text-[#f0cf70]',
        scaleBorder: 'border-[#14213d]/45',
        scaleHeader: 'bg-[#14213d] text-[#fdf6e2]',
        scaleSubHead: 'bg-[#faf6eb] text-[#14213d] border-[#c59b38]/40',
        photoBorder: 'border-[#c59b38]',
        photoFallback: 'bg-[#f4f1e6] text-[#14213d]',
        tableBorder: 'border-[#14213d]/45',
        theadClass: 'bg-[#14213d] text-white border-b-2 border-[#c59b38]',
        theadCellBorder: 'border-r border-white/15',
        zebraBg: 'bg-[#f9f7f1]',
        tfootClass: 'bg-[#f2ede0] border-[#14213d]/50 text-[#101935]',
        softBoxClass: 'bg-[#fdfbf6] border-[#c59b38]/45',
        watermarkColor: 'border-[#14213d] text-[#14213d]',
        chartBar: 'bg-[#1e3a8a]',
        qrBorder: 'border-[#c59b38]/75 bg-[#fdfbf6]',
        topBarStyle: undefined as string | undefined,
      };
    }
    if (tpl === 'emerald') {
      return {
        accentText: 'text-[#065f46]',
        titleText: 'text-[#054434]',
        outerBorder: 'border-[3px] border-double border-[#065f46]',
        innerBorder: 'border border-[#b78f3c]/65',
        cornerColor: 'border-[#b78f3c]',
        headerDivider: 'border-b-2 border-[#065f46]/30',
        logoBorder: 'border-[#065f46]/30',
        logoFallbackBg: 'bg-[#065f46] text-white border-[#b78f3c]',
        hairlineColor: 'bg-[#b78f3c]/70',
        bannerClass: 'bg-[#065f46] text-white border border-[#b78f3c]/40',
        bannerIcon: 'text-[#f0d08a]',
        scaleBorder: 'border-[#065f46]/40',
        scaleHeader: 'bg-[#065f46] text-white',
        scaleSubHead: 'bg-[#ecfdf5] text-[#065f46] border-[#065f46]/20',
        photoBorder: 'border-[#065f46]/40',
        photoFallback: 'bg-[#ecfdf5] text-[#065f46]',
        tableBorder: 'border-[#065f46]/40',
        theadClass: 'bg-[#065f46] text-white border-b-2 border-[#b78f3c]/80',
        theadCellBorder: 'border-r border-white/15',
        zebraBg: 'bg-[#f4fbf7]',
        tfootClass: 'bg-[#e7f6ee] border-[#065f46]/45 text-[#054434]',
        softBoxClass: 'bg-[#f6fcf8] border-[#065f46]/25',
        watermarkColor: 'border-[#065f46] text-[#065f46]',
        chartBar: 'bg-[#059669]',
        qrBorder: 'border-[#065f46]/35 bg-[#f4fbf7]',
        topBarStyle: undefined as string | undefined,
      };
    }
    if (tpl === 'center') {
      return {
        accentText: 'text-[#1e3a5f]',
        titleText: 'text-[#13294b]',
        outerBorder: 'border-[3px] border-double border-[#1e3a5f]',
        innerBorder: 'border border-[#b88b32]/75',
        cornerColor: 'border-[#b88b32]',
        headerDivider: 'border-b-2 border-[#b88b32]/55',
        logoBorder: 'border-[#b88b32]/65',
        logoFallbackBg: 'bg-[#1e3a5f] text-[#f5df98] border-[#b88b32]',
        hairlineColor: 'bg-[#b88b32]/75',
        bannerClass: 'bg-[#1e3a5f] text-[#fdf7e7] border border-[#b88b32]/65',
        bannerIcon: 'text-[#f0cf70]',
        scaleBorder: 'border-[#1e3a5f]/40',
        scaleHeader: 'bg-[#1e3a5f] text-white',
        scaleSubHead: 'bg-[#f4f7fb] text-[#1e3a5f] border-[#1e3a5f]/20',
        photoBorder: 'border-[#b88b32]',
        photoFallback: 'bg-[#f2f5fa] text-[#1e3a5f]',
        tableBorder: 'border-[#1e3a5f]/40',
        theadClass: 'bg-[#1e3a5f] text-white border-b-2 border-[#b88b32]/85',
        theadCellBorder: 'border-r border-white/15',
        zebraBg: 'bg-[#f6f8fc]',
        tfootClass: 'bg-[#edf2f8] border-[#1e3a5f]/45 text-[#13294b]',
        softBoxClass: 'bg-[#f9fbfd] border-[#1e3a5f]/25',
        watermarkColor: 'border-[#1e3a5f] text-[#1e3a5f]',
        chartBar: 'bg-[#1e3a5f]',
        qrBorder: 'border-[#b88b32]/70 bg-[#fafbfe]',
        topBarStyle: undefined as string | undefined,
      };
    }
    if (tpl === 'modern') {
      return {
        accentText: 'text-[#0f4c5c]',
        titleText: 'text-slate-900',
        outerBorder: 'border border-slate-200',
        innerBorder: '',
        cornerColor: '',
        headerDivider: 'border-b border-slate-200',
        logoBorder: 'border-slate-200',
        logoFallbackBg: 'bg-[#0f4c5c] text-white border-[#0f8f7f]',
        hairlineColor: 'bg-slate-300',
        bannerClass: 'bg-[#0f4c5c] text-white',
        bannerIcon: 'text-cyan-200',
        scaleBorder: 'border-slate-200',
        scaleHeader: 'bg-slate-800 text-white',
        scaleSubHead: 'bg-slate-100 text-slate-700 border-slate-200',
        photoBorder: 'border-slate-300',
        photoFallback: 'bg-slate-100 text-[#0f4c5c]',
        tableBorder: 'border-slate-300',
        theadClass: 'bg-slate-800 text-white',
        theadCellBorder: 'border-r border-white/15',
        zebraBg: 'bg-slate-50/80',
        tfootClass: 'bg-slate-100 border-slate-300 text-slate-900',
        softBoxClass: 'bg-slate-50 border-slate-200',
        watermarkColor: 'border-[#0f4c5c] text-[#0f4c5c]',
        chartBar: 'bg-[#0f8f7f]',
        qrBorder: 'border-[#0f8f7f]/40 bg-[#f4fafb]',
        topBarStyle: 'linear-gradient(90deg, #0f4c5c 0%, #0f8f7f 55%, #1e40af 100%)',
      };
    }
    // classic (Board Classic)
    return {
      accentText: 'text-[#0f4c5c]',
      titleText: 'text-[#0f2f38]',
      outerBorder: 'border-[3px] border-double border-[#0f4c5c]',
      innerBorder: 'border border-[#0f4c5c]/45',
      cornerColor: 'border-[#b48a3e]',
      headerDivider: 'border-b-2 border-[#0f4c5c]/25',
      logoBorder: 'border-[#0f4c5c]/25',
      logoFallbackBg: 'bg-[#0f4c5c] text-white border-[#b48a3e]',
      hairlineColor: 'bg-[#b48a3e]/65',
      bannerClass: 'bg-[#0f4c5c] text-white',
      bannerIcon: 'text-[#f0d08a]',
      scaleBorder: 'border-[#0f4c5c]/40',
      scaleHeader: 'bg-[#0f4c5c] text-white',
      scaleSubHead: 'bg-[#edf6f8] text-[#0f4c5c] border-[#0f4c5c]/20',
      photoBorder: 'border-[#0f4c5c]/35',
      photoFallback: 'bg-[#edf6f8] text-[#0f4c5c]',
      tableBorder: 'border-[#0f4c5c]/40',
      theadClass: 'bg-[#0f4c5c] text-white',
      theadCellBorder: 'border-r border-white/15',
      zebraBg: 'bg-[#f4f8f9]',
      tfootClass: 'bg-[#edf6f8] border-[#0f4c5c]/40 text-[#0f2f38]',
      softBoxClass: 'bg-[#f8fcfc] border-[#0f4c5c]/30',
      watermarkColor: 'border-[#0f4c5c] text-[#0f4c5c]',
      chartBar: 'bg-[#0f8f7f]',
      qrBorder: 'border-[#0f4c5c]/35 bg-[#f4fafb]',
      topBarStyle: undefined as string | undefined,
    };
  })();

  const accentText = theme.accentText;
  const theadClass = theme.theadClass;
  const theadCellBorder = theme.theadCellBorder;
  const softBoxClass = theme.softBoxClass;

  return (
    <div
      ref={sheetRef}
      className={`transcript-print-page relative bg-white text-slate-900 overflow-hidden break-inside-avoid ${options.bwMode ? 'grayscale' : ''} ${
        hasOrnateFrame
          ? `${desk ? 'p-2.5' : 'p-2 sm:p-2.5 print:p-2'} ${theme.outerBorder}`
          : `${theme.outerBorder} ${desk ? 'rounded-none' : 'rounded-xl print:rounded-none'}`
      }`}
    >
      {/* Top Accent Bar for Modern Template */}
      {theme.topBarStyle && (
        <div
          className="h-1.5 w-full"
          style={{ background: theme.topBarStyle }}
        />
      )}

      <div
        className={`relative ${
          hasOrnateFrame
            ? `${theme.innerBorder} ${desk ? 'px-5 pt-3.5 pb-2.5' : 'px-3.5 sm:px-5 print:px-4 pt-3 sm:pt-3.5 print:pt-2.5 pb-2.5 print:pb-2'}`
            : desk
              ? 'px-5 pt-3.5 pb-2.5'
              : 'px-3.5 sm:px-5 print:px-4 pt-3 sm:pt-3.5 print:pt-2.5 pb-2.5 print:pb-2'
        }`}
      >
        {/* Ornate Corner Flourishes (Classic, Royal, Emerald) */}
        {hasOrnateFrame && (
          <>
            <span className={`pointer-events-none absolute top-1.5 left-1.5 w-3 h-3 border-t-2 border-l-2 ${theme.cornerColor}`} />
            <span className={`pointer-events-none absolute top-1.5 right-1.5 w-3 h-3 border-t-2 border-r-2 ${theme.cornerColor}`} />
            <span className={`pointer-events-none absolute bottom-1.5 left-1.5 w-3 h-3 border-b-2 border-l-2 ${theme.cornerColor}`} />
            <span className={`pointer-events-none absolute bottom-1.5 right-1.5 w-3 h-3 border-b-2 border-r-2 ${theme.cornerColor}`} />
          </>
        )}

        {/* Watermark Background Logo */}
        {options.showWatermark && !bw && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden opacity-[0.045] select-none"
          >
            {institute.logoDataUrl ? (
              <img
                src={institute.logoDataUrl}
                alt=""
                className="w-[260px] h-[260px] object-contain grayscale"
              />
            ) : (
              <div className={`w-[240px] h-[240px] rounded-full border-[6px] flex items-center justify-center text-[56px] font-black tracking-widest ${theme.watermarkColor}`}>
                {institute.logoInitials || institute.code?.slice(0, 3) || 'EDU'}
              </div>
            )}
          </div>
        )}

        <div className="relative z-10 space-y-2.5 print:space-y-1.5">
          {/* Header Section */}
          <div className={`pb-2 print:pb-1.5 ${theme.headerDivider}`}>
            <div
              className={`flex ${
                desk
                  ? 'flex-row items-center'
                  : 'flex-col sm:flex-row print:flex-row items-center print:items-center'
              } justify-between gap-3`}
            >
              {/* Left Slot: Student Photo (Center Crest template) OR Institute Logo (all other 5 templates) */}
              {isCenterLogo ? (
                options.showPhoto ? (
                  <div className="shrink-0 flex items-center justify-center">
                    <div
                      className={`w-[72px] h-[88px] rounded-[6px] border-2 bg-white overflow-hidden flex items-center justify-center shadow-2xs ${theme.photoBorder}`}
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
                            className={`w-9 h-9 rounded-full font-bold text-xs flex items-center justify-center mx-auto ${theme.photoFallback}`}
                          >
                            {initials}
                          </div>
                          <div className="text-[7.5px] font-semibold text-slate-400 uppercase mt-1">
                            {tx('Photo', 'ছবি')}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className={`${desk ? 'block' : 'hidden sm:block print:block'} w-[72px] shrink-0`} />
                )
              ) : (
                <div className="shrink-0 flex items-center justify-center">
                  {institute.logoDataUrl ? (
                    <img
                      src={institute.logoDataUrl}
                      alt={institute.name}
                      className={`${desk ? 'w-[70px] h-[70px]' : 'w-[60px] h-[60px] sm:w-[70px] sm:h-[70px] print:w-[66px] print:h-[66px]'} object-contain rounded-lg border bg-white p-1 shadow-xs ${theme.logoBorder}`}
                    />
                  ) : (
                    <div
                      className={`${desk ? 'w-[70px] h-[70px]' : 'w-[60px] h-[60px] sm:w-[70px] sm:h-[70px] print:w-[66px] print:h-[66px]'} rounded-full flex items-center justify-center font-extrabold text-lg tracking-wider border-[3px] shadow-xs ${theme.logoFallbackBg}`}
                    >
                      {institute.logoInitials || 'SCH'}
                    </div>
                  )}
                </div>
              )}

              {/* Center: Optional Centered Logo (Center Crest) + Institute Title & Transcript Banner */}
              <div className="flex-1 text-center min-w-0 px-1">
                {isCenterLogo && (
                  <div className="flex justify-center mb-1">
                    {institute.logoDataUrl ? (
                      <img
                        src={institute.logoDataUrl}
                        alt={institute.name}
                        className="w-[46px] h-[46px] print:w-[42px] print:h-[42px] object-contain rounded-full border bg-white p-0.5 shadow-xs border-[#b88b32]/65"
                      />
                    ) : (
                      <div
                        className={`w-[46px] h-[46px] print:w-[42px] print:h-[42px] rounded-full flex items-center justify-center font-extrabold text-sm tracking-wider border-2 shadow-xs ${theme.logoFallbackBg}`}
                      >
                        {institute.logoInitials || 'SCH'}
                      </div>
                    )}
                  </div>
                )}
                <h2
                  className={`${
                    isCenterLogo
                      ? desk
                        ? 'text-[19px]'
                        : 'text-[17px] sm:text-[19px] print:text-[18.5px]'
                      : desk
                        ? 'text-[22px]'
                        : 'text-lg sm:text-[22px] print:text-[21px]'
                  } font-extrabold leading-tight tracking-tight ${theme.titleText} ${useSerifHeading ? 'font-serif' : ''}`}
                >
                  {instituteHeading}
                </h2>
                <p className="text-[10px] text-slate-600 mt-0.5 leading-snug">
                  {instituteAddress}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-[9.5px] font-semibold text-slate-700 mt-0.5">
                  {institute.code && (
                    <span>
                      {tx('EIIN / Code:', 'ইআইআইএন / কোড:')} {num(institute.code)}
                    </span>
                  )}
                  {institute.phone && (
                    <span>
                      {tx('Phone:', 'ফোন:')} {num(institute.phone)}
                    </span>
                  )}
                </div>

                <div className="mt-1.5 flex items-center justify-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`hidden ${desk ? 'inline-block' : 'sm:inline-block print:inline-block'} h-[1px] w-7 shrink-0 ${theme.hairlineColor}`}
                  />
                  <div
                    className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-0.5 rounded-full text-center leading-snug ${
                      desk ? 'text-[10.5px]' : 'text-[10px] sm:text-[10.5px]'
                    } font-bold uppercase tracking-wider ${theme.bannerClass}`}
                  >
                    <Award className={`w-3.5 h-3.5 shrink-0 ${theme.bannerIcon}`} />
                    <span>
                      {tx('Academic Transcript', 'একাডেমিক ট্রান্সক্রিপ্ট')}
                    </span>
                  </div>
                  <span
                    aria-hidden="true"
                    className={`hidden ${desk ? 'inline-block' : 'sm:inline-block print:inline-block'} h-[1px] w-7 shrink-0 ${theme.hairlineColor}`}
                  />
                </div>
              </div>

              {/* Right: Compact Official Grading Scale Table */}
              {options.showGradeScale ? (
                <div
                  className={`shrink-0 w-[150px] rounded-[6px] overflow-hidden bg-white border ${theme.scaleBorder}`}
                >
                  <div
                    className={`text-[8.5px] font-bold text-center py-0.5 tracking-wide uppercase ${theme.scaleHeader}`}
                  >
                    {tx('Grading Scale', 'গ্রেডিং স্কেল')} ({scaleTitle})
                  </div>
                  <table className="w-full text-[8.5px] leading-tight border-collapse">
                    <thead>
                      <tr className={`font-bold border-b ${theme.scaleSubHead}`}>
                        <th className="py-0.5 px-1.5 text-left">{tx('Marks', 'নম্বর')}</th>
                        <th className="py-0.5 px-1 text-center">{tx('Grade', 'গ্রেড')}</th>
                        <th className="py-0.5 px-1.5 text-right">{tx('GP', 'পয়েন্ট')}</th>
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
                <div className={`${desk ? 'block' : 'hidden sm:block print:block'} w-[70px] shrink-0`} />
              )}
            </div>
          </div>

          {/* Student Identity Card + Passport Photo (Clean Board-Style Aligned 3-Column Table) */}
          <div
            className={`flex ${
              desk ? 'flex-row' : 'flex-col-reverse sm:flex-row print:flex-row'
            } items-stretch gap-2.5`}
          >
            <div
              className={`flex-1 min-w-0 rounded-[7px] border overflow-hidden ${softBoxClass}`}
            >
              <div
                className={`grid ${
                  desk
                    ? 'grid-cols-[1.28fr_1.08fr_1.04fr]'
                    : 'grid-cols-1 sm:grid-cols-[1.28fr_1.08fr_1.04fr] print:grid-cols-[1.28fr_1.08fr_1.04fr]'
                } h-full`}
              >
                {/* Column 1: Student Name, Father's Name, Mother's Name */}
                <div
                  className={`${
                    desk
                      ? 'border-r'
                      : 'sm:border-r print:border-r border-b sm:border-b-0 print:border-b-0'
                  } ${bw ? 'border-black/25' : 'border-slate-200/90'} px-2.5 py-2 flex items-center min-w-0`}
                >
                  <table className="w-full border-collapse text-[9.5px] leading-[1.35]">
                    <tbody>
                      <tr>
                        <td
                          className={`py-[2.5px] pr-1 font-semibold text-slate-600 whitespace-nowrap align-top ${
                            isBn ? 'w-[76px]' : 'w-[72px]'
                          }`}
                        >
                          {tx('Student Name', 'শিক্ষার্থীর নাম')}
                        </td>
                        <td className="py-[2.5px] pr-1 font-semibold text-slate-500 w-[7px] align-top">:</td>
                        <td className="py-[2.5px] font-extrabold text-[10.5px] text-slate-900 align-top break-words">
                          {isBn && student?.nameBn ? student.nameBn : row.name}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-[2.5px] pr-1 font-semibold text-slate-600 whitespace-nowrap align-top">
                          {tx("Father's Name", 'পিতার নাম')}
                        </td>
                        <td className="py-[2.5px] pr-1 font-semibold text-slate-500 w-[7px] align-top">:</td>
                        <td className="py-[2.5px] font-bold text-slate-900 align-top break-words">
                          {fatherName
                            ? isBn && student?.fatherNameBn
                              ? student.fatherNameBn
                              : fatherName
                            : '—'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-[2.5px] pr-1 font-semibold text-slate-600 whitespace-nowrap align-top">
                          {tx("Mother's Name", 'মাতার নাম')}
                        </td>
                        <td className="py-[2.5px] pr-1 font-semibold text-slate-500 w-[7px] align-top">:</td>
                        <td className="py-[2.5px] font-bold text-slate-900 align-top break-words">
                          {motherName
                            ? isBn && student?.motherNameBn
                              ? student.motherNameBn
                              : motherName
                            : '—'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Column 2: Roll No., Student ID, Class-Shift-Section */}
                <div
                  className={`${
                    desk
                      ? 'border-r'
                      : 'sm:border-r print:border-r border-b sm:border-b-0 print:border-b-0'
                  } ${bw ? 'border-black/25' : 'border-slate-200/90'} px-2.5 py-2 flex items-center min-w-0`}
                >
                  <table className="w-full border-collapse text-[9.5px] leading-[1.35]">
                    <tbody>
                      <tr>
                        <td
                          className={`py-[2.5px] pr-1 font-semibold text-slate-600 whitespace-nowrap align-top ${
                            isBn ? 'w-[74px]' : 'w-[72px]'
                          }`}
                        >
                          {tx('Roll No.', 'রোল নং')}
                        </td>
                        <td className="py-[2.5px] pr-1 font-semibold text-slate-500 w-[7px] align-top">:</td>
                        <td className={`py-[2.5px] font-mono-num font-extrabold text-[10.5px] align-top ${accentText}`}>
                          {num(row.roll)}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-[2.5px] pr-1 font-semibold text-slate-600 whitespace-nowrap align-top">
                          {tx('Student ID', 'শিক্ষার্থী আইডি')}
                        </td>
                        <td className="py-[2.5px] pr-1 font-semibold text-slate-500 w-[7px] align-top">:</td>
                        <td className="py-[2.5px] font-mono-num font-extrabold text-slate-900 align-top">
                          {num(row.studentCode)}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-[2.5px] pr-1 font-semibold text-slate-600 whitespace-nowrap align-top">
                          {hasSpecificGroup
                            ? tx('Class-Shift-Grp', 'শ্রেণি-শিফট-গ্রুপ')
                            : tx('Class-Shift-Sec', 'শ্রেণি-শিফট-শাখা')}
                        </td>
                        <td className="py-[2.5px] pr-1 font-semibold text-slate-500 w-[7px] align-top">:</td>
                        <td className="py-[2.5px] font-bold text-slate-900 align-top break-words">
                          {classShiftLabel}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Column 3: Exam Name, Session / Year, Mobile No. */}
                <div className="px-2.5 py-2 flex items-center min-w-0">
                  <table className="w-full border-collapse text-[9.5px] leading-[1.35]">
                    <tbody>
                      <tr>
                        <td
                          className={`py-[2.5px] pr-1 font-semibold text-slate-600 whitespace-nowrap align-top ${
                            isBn ? 'w-[54px]' : 'w-[48px]'
                          }`}
                        >
                          {tx('Exam', 'পরীক্ষা')}
                        </td>
                        <td className="py-[2.5px] pr-1 font-semibold text-slate-500 w-[7px] align-top">:</td>
                        <td className="py-[2.5px] font-bold text-slate-900 align-top break-words">
                          {localizedExamTitle}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-[2.5px] pr-1 font-semibold text-slate-600 whitespace-nowrap align-top">
                          {tx('Session', 'শিক্ষাবর্ষ')}
                        </td>
                        <td className="py-[2.5px] pr-1 font-semibold text-slate-500 w-[7px] align-top">:</td>
                        <td className="py-[2.5px] font-mono-num font-bold text-slate-900 align-top">
                          {num(student?.session || resultDoc.academicYear)}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-[2.5px] pr-1 font-semibold text-slate-600 whitespace-nowrap align-top">
                          {tx('Mobile', 'মোবাইল')}
                        </td>
                        <td className="py-[2.5px] pr-1 font-semibold text-slate-500 w-[7px] align-top">:</td>
                        <td className="py-[2.5px] font-mono-num font-bold text-slate-900 align-top whitespace-nowrap">
                          {mobileNumber ? num(mobileNumber) : '—'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {options.showPhoto && !isCenterLogo && (
              <div
                className={`shrink-0 ${
                  desk ? 'self-stretch' : 'self-center sm:self-stretch print:self-stretch'
                } flex items-center justify-center`}
              >
                <div
                  className={`w-[68px] h-[80px] rounded-[6px] border-2 bg-white overflow-hidden flex items-center justify-center ${theme.photoBorder}`}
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
                        className={`w-9 h-9 rounded-full font-bold text-xs flex items-center justify-center mx-auto ${theme.photoFallback}`}
                      >
                        {initials}
                      </div>
                      <div className="text-[8px] font-semibold text-slate-400 uppercase mt-1">
                        {tx('Photo', 'ছবি')}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Marks Table */}
          <div
            className={`${desk ? 'overflow-visible' : 'overflow-x-auto print:overflow-visible'} rounded-[7px] border ${theme.tableBorder}`}
          >
            <table className="w-full border-collapse text-[10.5px]">
              <thead>
                <tr className={`font-bold ${theadClass}`}>
                  <th
                    rowSpan={2}
                    className={`py-1 px-2 text-left w-[48px] align-middle ${theadCellBorder}`}
                  >
                    {tx('Code', 'কোড')}
                  </th>
                  <th
                    rowSpan={2}
                    className={`py-1 px-2 text-left align-middle ${theadCellBorder}`}
                  >
                    {tx('Subject Name', 'বিষয়ের নাম')}
                  </th>
                  <th
                    rowSpan={2}
                    className={`py-1 px-1.5 text-center w-[52px] align-middle whitespace-nowrap ${theadCellBorder}`}
                  >
                    {tx('Full', 'পূর্ণমান')}
                  </th>
                  <th
                    colSpan={showCtColumn ? 4 : 3}
                    className={`py-[3px] px-1.5 text-center text-[9.5px] tracking-wide border-b ${
                      bw ? 'border-black/40' : 'border-white/25'
                    } ${theadCellBorder}`}
                  >
                    {tx('Obtained Marks', 'প্রাপ্ত নম্বর')}
                  </th>
                  <th
                    rowSpan={2}
                    className={`py-1 px-1.5 text-center w-[56px] align-middle leading-[1.15] ${theadCellBorder}`}
                  >
                    {tx('Total', 'মোট নম্বর')}
                  </th>
                  {options.showHighest && (
                    <th
                      rowSpan={2}
                      className={`py-1 px-1.5 text-center w-[48px] align-middle ${theadCellBorder}`}
                    >
                      {tx('High', 'সর্বোচ্চ')}
                    </th>
                  )}
                  <th
                    rowSpan={2}
                    className={`py-1 px-1.5 text-center w-[46px] align-middle ${theadCellBorder}`}
                  >
                    {tx('Grade', 'গ্রেড')}
                  </th>
                  <th
                    rowSpan={2}
                    className="py-1 px-1 text-center w-[52px] align-middle leading-[1.15]"
                  >
                    {tx('GP', 'গ্রেড পয়েন্ট')}
                  </th>
                </tr>
                <tr className={`font-semibold text-[9.5px] ${theadClass}`}>
                  <th className={`py-[2.5px] px-1.5 text-center w-[42px] ${theadCellBorder}`}>
                    {tx('WR', 'লিখিত')}
                  </th>
                  <th className={`py-[2.5px] px-1.5 text-center w-[40px] ${theadCellBorder}`}>
                    {tx('MCQ', 'নৈর্ব.')}
                  </th>
                  <th className={`py-[2.5px] px-1.5 text-center w-[38px] ${theadCellBorder}`}>
                    {tx('PR', 'ব্যব.')}
                  </th>
                  {showCtColumn && (
                    <th className={`py-[2.5px] px-1.5 text-center w-[36px] ${theadCellBorder}`}>
                      {tx('CT', 'সিটি')}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {displayRows.map((item, idx) => {
                  const { col, sub, combined, paperIndex, groupKey } = item;
                  const isOpt = Boolean(
                    sub.fourthSubject || col.subjectType === 'Optional (4th)'
                  );
                  const isFailedOrAbsent = sub.absent || !sub.passed;
                  const isPairSecond = Boolean(combined && paperIndex === 1);
                  const isCombinedFail = Boolean(combined && (combined.absentAll || !combined.passed));
                  const showPr =
                    analytics.hasPracticalBySub[col.subjectId] || (sub.practical || 0) > 0;
                  const showCt =
                    analytics.hasCtBySub[col.subjectId] || sub.ctMark !== undefined;
                  const highest = analytics.highestBySub[col.subjectId] ?? 0;
                  const combHighest = groupKey ? highestCombinedByGroup[groupKey] ?? 0 : 0;

                  const rowBorderClass = isPairSecond
                    ? bw
                      ? 'border-t border-dashed border-black/25'
                      : 'border-t border-dashed border-slate-300/90'
                    : idx === 0
                      ? ''
                      : 'border-t border-slate-200';

                  const rowBgClass = combined
                    ? isCombinedFail || isFailedOrAbsent
                      ? bw
                        ? 'bg-neutral-100'
                        : 'bg-rose-50/75'
                      : idx % 2 === 1
                        ? theme.zebraBg
                        : 'bg-white'
                    : isFailedOrAbsent
                      ? bw
                        ? 'bg-neutral-100'
                        : 'bg-rose-50/85'
                      : idx % 2 === 1
                        ? theme.zebraBg
                        : 'bg-white';

                  const mergedCellBg = isCombinedFail
                    ? bw
                      ? 'bg-neutral-100 text-black'
                      : 'bg-rose-50/90 text-rose-700'
                    : bw
                      ? 'bg-white text-black'
                      : 'bg-white text-slate-900';

                  return (
                    <tr key={col.subjectId} className={`${rowBorderClass} ${rowBgClass}`}>
                      <td className="py-[4px] print:py-[2.5px] px-2 font-mono-num text-slate-600 border-r border-slate-200">
                        {num(col.subjectCode)}
                      </td>
                      <td className="py-[4px] print:py-[2.5px] px-2 font-semibold text-slate-900 border-r border-slate-200/80">
                        <span>{localizeSubjectName(col.subjectName, isBn)}</span>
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
                      <td className="py-[4px] print:py-[2.5px] px-1.5 text-center font-mono-num text-slate-600 border-r border-slate-200/80">
                        {num(sub.fullMarks || col.fullMarks)}
                      </td>
                      <td className="py-[4px] print:py-[2.5px] px-1.5 text-center font-mono-num border-r border-slate-200/80">
                        {sub.absent ? (
                          <span className={`text-[9.5px] font-bold ${bw ? 'text-black underline' : 'text-rose-700'}`}>
                            {tx('AB', 'অনু.')}
                          </span>
                        ) : (
                          num(sub.written)
                        )}
                      </td>
                      <td className="py-[4px] print:py-[2.5px] px-1.5 text-center font-mono-num border-r border-slate-200/80">
                        {sub.absent ? (
                          <span className={`text-[9.5px] font-bold ${bw ? 'text-black underline' : 'text-rose-700'}`}>
                            {tx('AB', 'অনু.')}
                          </span>
                        ) : (
                          num(sub.mcq)
                        )}
                      </td>
                      <td className="py-[4px] print:py-[2.5px] px-1.5 text-center font-mono-num text-slate-600 border-r border-slate-200">
                        {sub.absent ? '—' : showPr ? num(sub.practical) : '—'}
                      </td>
                      {showCtColumn && (
                        <td className="py-[4px] print:py-[2.5px] px-1.5 text-center font-mono-num text-slate-600 border-r border-slate-200">
                          {sub.absent ? '—' : showCt ? num(sub.ctMark ?? '—') : '—'}
                        </td>
                      )}

                      {/* Combined Pair: merge Total, High, Grade, GP directly in main columns */}
                      {combined ? (
                        paperIndex === 0 && (
                          <>
                            <td
                              rowSpan={2}
                              className={`py-[4px] print:py-[2.5px] px-1.5 text-center font-mono-num align-middle border-r border-t border-slate-200 ${mergedCellBg}`}
                            >
                              {combined.absentAll ? (
                                <span className={`font-extrabold ${bw ? 'text-black underline' : 'text-rose-700'}`}>
                                  {tx('AB', 'অনু.')}
                                </span>
                              ) : (
                                <div className="leading-tight">
                                  <div
                                    className={`font-extrabold text-[11px] ${
                                      isCombinedFail && !bw ? 'text-rose-700' : 'text-slate-900'
                                    }`}
                                  >
                                    {num(combined.total)}
                                  </div>
                                  <div className="text-[8px] font-medium text-slate-500 mt-[1px] whitespace-nowrap">
                                    ({combined.p1Absent ? tx('AB', 'অনু.') : num(combined.p1Total)}+
                                    {combined.p2Absent ? tx('AB', 'অনু.') : num(combined.p2Total)})
                                  </div>
                                </div>
                              )}
                            </td>
                            {options.showHighest && (
                              <td
                                rowSpan={2}
                                className={`py-[4px] print:py-[2.5px] px-1.5 text-center font-mono-num font-semibold align-middle border-r border-t border-slate-200 ${
                                  bw ? 'bg-white text-black' : `bg-white ${accentText}`
                                }`}
                              >
                                {combHighest > 0 ? num(combHighest) : '—'}
                              </td>
                            )}
                            <td
                              rowSpan={2}
                              className={`py-[4px] print:py-[2.5px] px-1.5 text-center align-middle border-r border-t border-slate-200 ${mergedCellBg}`}
                            >
                              <span
                                className={`inline-block min-w-[24px] text-[10px] font-extrabold px-1 py-[1px] rounded ${
                                  isCombinedFail
                                    ? bw
                                      ? 'border border-black font-black text-black bg-white'
                                      : 'bg-rose-600 text-white'
                                    : bw
                                      ? 'text-black'
                                      : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                }`}
                              >
                                {combined.grade === 'AB' ? tx('AB', 'অনু.') : combined.grade}
                              </span>
                            </td>
                            <td
                              rowSpan={2}
                              className={`py-[4px] print:py-[2.5px] px-1.5 text-center font-mono-num font-bold align-middle border-t border-slate-200 ${mergedCellBg}`}
                            >
                              {num(combined.gpa.toFixed(2))}
                            </td>
                          </>
                        )
                      ) : (
                        <>
                          <td
                            className={`py-[4px] print:py-[2.5px] px-1.5 text-center font-mono-num font-extrabold border-r border-slate-200/80 ${
                              isFailedOrAbsent && !bw ? 'text-rose-700' : 'text-slate-900'
                            }`}
                          >
                            {sub.absent ? tx('AB', 'অনু.') : num(sub.total)}
                          </td>
                          {options.showHighest && (
                            <td className={`py-[4px] print:py-[2.5px] px-1.5 text-center font-mono-num font-semibold border-r border-slate-200/80 ${accentText}`}>
                              {highest > 0 ? num(highest) : '—'}
                            </td>
                          )}
                          <td className="py-[4px] print:py-[2.5px] px-1.5 text-center border-r border-slate-200/80">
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
                              {sub.absent ? tx('AB', 'অনু.') : sub.grade}
                            </span>
                          </td>
                          <td
                            className={`py-[4px] print:py-[2.5px] px-1.5 text-center font-mono-num font-bold ${
                              isFailedOrAbsent && !bw ? 'text-rose-700' : 'text-slate-900'
                            }`}
                          >
                            {num(sub.gpa.toFixed(2))}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className={`border-t-2 font-extrabold ${theme.tfootClass}`}>
                  <td colSpan={2} className="py-[4px] print:py-[3px] px-2 text-left border-r border-slate-200">
                    {tx('Grand Total & Result', 'সর্বমোট নম্বর ও ফলাফল')}
                    <span className={`ml-1.5 font-mono-num text-[10px] font-bold ${accentText}`}>
                      ({num(analytics.totalPct.toFixed(2))}%)
                    </span>
                  </td>
                  <td className="py-[4px] print:py-[3px] px-1.5 text-center font-mono-num border-r border-slate-200">
                    {num(row.totalFull)}
                  </td>
                  <td
                    colSpan={showCtColumn ? 4 : 3}
                    className="py-[4px] print:py-[3px] px-1.5 text-center text-[9.5px] font-semibold text-slate-600 border-r border-slate-200"
                  >
                    {analytics.hasOptional
                      ? tx('Incl. optional subject', 'ঐচ্ছিক বিষয়সহ')
                      : `${num(
                          hasAnyCombined
                            ? displayRows.filter((d) => !d.combined || d.paperIndex === 0).length
                            : rawSubjectRows.length
                        )} ${tx('Subjects', 'টি বিষয়')}`}
                  </td>
                  <td className="py-[4px] print:py-[3px] px-1.5 text-center font-mono-num text-[11.5px] border-r border-slate-200">
                    {num(row.totalObtained)}
                  </td>
                  {options.showHighest && (
                    <td className={`py-[4px] print:py-[3px] px-1.5 text-center font-mono-num text-[10px] border-r border-slate-200 ${accentText}`}>
                      {num(resultDoc.summary.highestTotal)}
                    </td>
                  )}
                  <td
                    className={`py-[4px] print:py-[3px] px-1.5 text-center border-r border-slate-200 ${
                      bw ? 'text-black' : effectivePassed ? 'text-emerald-800' : 'text-rose-700'
                    }`}
                  >
                    {effectiveLetterGrade}
                  </td>
                  <td
                    className={`py-[4px] print:py-[3px] px-1.5 text-center font-mono-num ${
                      bw ? 'text-black' : effectivePassed ? accentText : 'text-rose-700'
                    }`}
                  >
                    {num(effectiveGpa.toFixed(2))}
                  </td>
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
                {isBn ? numberToWordsBn(row.totalObtained) : numberToWordsEn(row.totalObtained)}
              </span>
            </div>
          )}

          {/* Failed / Absent Subjects Callout */}
          {(localizedFailedNames.length > 0 || localizedAbsentNames.length > 0) && (
            <div
              className={`rounded-[7px] border px-2.5 py-1.5 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[10.5px] ${
                bw ? 'border-black bg-white text-black' : 'border-rose-200 bg-rose-50/80 text-rose-800'
              }`}
            >
              {localizedFailedNames.length > 0 && (
                <div className="flex items-center gap-1 font-semibold">
                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {tx(
                      `Failed in ${localizedFailedNames.length} subject(s):`,
                      `অকৃতকার্য বিষয় (${num(localizedFailedNames.length)}টি):`
                    )}{' '}
                    <strong>{localizedFailedNames.join(', ')}</strong>
                  </span>
                </div>
              )}
              {localizedAbsentNames.length > 0 && (
                <div className="flex items-center gap-1 font-semibold">
                  <span>
                    {tx(
                      `Absent in ${localizedAbsentNames.length} subject(s):`,
                      `অনুপস্থিত বিষয় (${num(localizedAbsentNames.length)}টি):`
                    )}{' '}
                    <strong>{localizedAbsentNames.join(', ')}</strong>
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Summary KPI Strip (5 boxes) + Large Scan-to-Verify QR Card on the Right */}
          <div
            className={`flex ${
              desk ? 'flex-row' : 'flex-col sm:flex-row print:flex-row'
            } items-stretch gap-2`}
          >
            <div
              className={`flex-1 grid ${
                desk ? 'grid-cols-5' : 'grid-cols-2 sm:grid-cols-5 print:grid-cols-5'
              } gap-1.5`}
            >
              <div className={`p-2 rounded-[7px] border text-center flex flex-col justify-center ${softBoxClass}`}>
                <div className="text-[8px] font-semibold uppercase tracking-wide text-slate-500">
                  {tx('Marks Obtained', 'প্রাপ্ত নম্বর')}
                </div>
                <div className="text-[12px] font-extrabold font-mono-num text-slate-900 mt-0.5 leading-tight">
                  {num(row.totalObtained)} / {num(row.totalFull)}
                </div>
                <div className={`text-[9px] font-bold font-mono-num mt-0.5 ${accentText}`}>
                  {num(analytics.totalPct.toFixed(2))}%
                </div>
              </div>

              <div className={`p-2 rounded-[7px] border text-center flex flex-col justify-center ${softBoxClass}`}>
                <div className="text-[8px] font-semibold uppercase tracking-wide text-slate-500">
                  {resultDoc.gradingScale === 'cgpa4'
                    ? tx('Final CGPA', 'চূড়ান্ত সিজিপিএ')
                    : tx('Final GPA', 'গ্রেড পয়েন্ট')}
                </div>
                <div
                  className={`text-[15px] font-extrabold font-mono-num mt-0.5 leading-tight ${
                    bw ? 'text-black' : effectivePassed ? accentText : 'text-rose-700'
                  }`}
                >
                  {num(effectiveGpa.toFixed(2))}
                </div>
                {effectiveGpaWithoutOptional !== null && (
                  <div className="text-[8px] font-semibold text-slate-500 font-mono-num mt-0.5">
                    {tx('W/O 4th:', '৪র্থ ছাড়া:')} {num(effectiveGpaWithoutOptional.toFixed(2))}
                  </div>
                )}
              </div>

              <div className={`p-2 rounded-[7px] border text-center flex flex-col justify-center ${softBoxClass}`}>
                <div className="text-[8px] font-semibold uppercase tracking-wide text-slate-500">
                  {tx('Overall Grade', 'সামগ্রিক গ্রেড')}
                </div>
                <div
                  className={`text-[16px] font-extrabold mt-0.5 leading-tight ${
                    bw ? 'text-black' : effectivePassed ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {effectiveLetterGrade}
                </div>
              </div>

              <div className={`p-2 rounded-[7px] border text-center flex flex-col justify-center ${softBoxClass}`}>
                <div className="text-[8px] font-semibold uppercase tracking-wide text-slate-500">
                  {tx('Merit Position', 'মেধাক্রম')}
                </div>
                <div className="text-[12.5px] font-extrabold font-mono-num text-slate-900 mt-0.5 leading-tight">
                  {row.meritPosition > 0 ? getOrdinalLocalized(row.meritPosition, isBn) : '—'}
                </div>
                <div className="text-[8px] font-semibold text-slate-500 font-mono-num mt-0.5">
                  {tx('of', 'মোট')} {num(totalStudentsCount)} {tx('students', 'জন')}
                </div>
              </div>

              <div
                className={`${desk ? 'col-span-1' : 'col-span-2 sm:col-span-1 print:col-span-1'} p-2 rounded-[7px] border text-center flex flex-col justify-center ${
                  bw
                    ? 'border-black bg-white'
                    : effectivePassed
                      ? 'border-emerald-300 bg-emerald-50/85'
                      : 'border-rose-300 bg-rose-50/85'
                }`}
              >
                <div className="text-[8px] font-semibold uppercase tracking-wide text-slate-600">
                  {tx('Final Status', 'ফলাফল')}
                </div>
                <div
                  className={`text-[12px] font-extrabold mt-0.5 inline-flex items-center justify-center gap-1 ${
                    bw ? 'text-black' : effectivePassed ? 'text-emerald-800' : 'text-rose-700'
                  }`}
                >
                  {effectivePassed ? (
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                  ) : (
                    <XCircle className="w-3 h-3 shrink-0" />
                  )}
                  <span>{effectivePassed ? tx('PASSED', 'উত্তীর্ণ') : tx('FAILED', 'অনুত্তীর্ণ')}</span>
                </div>
                {options.showPromotion && promotionLabel && (
                  <div className="text-[8px] font-bold text-slate-700 leading-tight mt-0.5">
                    {promotionLabel}
                  </div>
                )}
              </div>
            </div>

            {/* Large Scan-Friendly QR Verification Card beside the 5 KPI boxes */}
            {options.showQr && qrSvg && (
              <div
                className={`shrink-0 ${
                  desk ? 'w-[86px] self-stretch' : 'self-center sm:self-stretch sm:w-[86px] print:self-stretch print:w-[86px]'
                } rounded-[7px] border p-1.5 flex flex-col items-center justify-center ${theme.qrBorder}`}
              >
                <div className="bg-white p-[3px] rounded border border-slate-200/90 shadow-2xs">
                  <svg
                    viewBox={qrSvg.viewBox}
                    className="w-[62px] h-[62px] block"
                    role="img"
                    aria-label="Scan to verify transcript"
                    shapeRendering="crispEdges"
                  >
                    <rect width="100%" height="100%" fill="#ffffff" />
                    <path d={qrSvg.path} fill="#000000" />
                  </svg>
                </div>
                <div className={`text-[6.5px] font-extrabold tracking-wider uppercase mt-1 leading-none whitespace-nowrap ${accentText}`}>
                  {tx('Scan to Verify', 'স্ক্যান যাচাই')}
                </div>
              </div>
            )}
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
                    <strong>{tx('Conduct', 'আচরণ')}:</strong> {localizeConduct(conduct, isBn)}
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
                      <span className="truncate font-semibold text-slate-700">
                        {localizeSubjectName(col.subjectName, isBn)}
                      </span>
                      <div className="relative h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="absolute inset-y-0 left-0 rounded-full bg-slate-300/80"
                          style={{ width: `${highPct}%` }}
                        />
                        <div
                          className={`absolute inset-y-0 left-0 rounded-full ${
                            sub.absent || !sub.passed ? (bw ? 'bg-black' : 'bg-rose-500') : theme.chartBar
                          }`}
                          style={{ width: `${stuPct}%` }}
                        />
                      </div>
                      <span className="text-right font-mono-num font-bold text-slate-700">
                        {sub.absent ? tx('AB', 'অনু.') : `${num(stuPct)}%`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Teacher's Remark Box */}
          <div className={`rounded-[7px] border px-2.5 py-1 flex items-start gap-1.5 text-[10px] ${softBoxClass}`}>
            <span className={`font-bold shrink-0 ${accentText}`}>
              {tx("Class Teacher's Remarks:", 'শ্রেণি শিক্ষকের মন্তব্য:')}
            </span>
            <span className="text-slate-800 italic leading-snug">{remarkText}</span>
          </div>

          {/* 3 Signatures Row — Exact Order: Guardian -> Class Teacher -> Principal / Head */}
          <div className="pt-6 print:pt-5 pb-1 grid grid-cols-3 gap-6 sm:gap-10 print:gap-10 text-center text-[9.5px] text-slate-700">
            {/* 1. Guardian's Signature */}
            <div className="flex flex-col items-center justify-end">
              <div className="h-[28px] print:h-[24px]" />
              <div className="w-full border-t border-slate-600 pt-1">
                <div className="font-bold text-slate-900 leading-tight">
                  {tx("Guardian's Signature", 'অভিভাবকের স্বাক্ষর')}
                </div>
                <div className="text-[8px] text-slate-500">
                  {tx('Signature & Date', 'স্বাক্ষর ও তারিখ')}
                </div>
              </div>
            </div>

            {/* 2. Class Teacher's Signature */}
            <div className="flex flex-col items-center justify-end">
              <div className="h-[28px] print:h-[24px] flex items-end justify-center mb-0.5">
                {assets?.teacherSignUrl && (
                  <img
                    src={assets.teacherSignUrl}
                    alt="Class Teacher Signature"
                    className="max-h-[26px] max-w-full object-contain"
                  />
                )}
              </div>
              <div className="w-full border-t border-slate-600 pt-1">
                <div className="font-bold text-slate-900 leading-tight">
                  {tx('Class Teacher', 'শ্রেণি শিক্ষক')}
                </div>
                <div className="text-[8px] text-slate-500">
                  {tx('Signature & Date', 'স্বাক্ষর ও তারিখ')}
                </div>
              </div>
            </div>

            {/* 3. Principal / Head Teacher's Signature */}
            <div className="flex flex-col items-center justify-end">
              <div className="h-[28px] print:h-[24px] flex items-end justify-center mb-0.5">
                {assets?.principalSignUrl && (
                  <img
                    src={assets.principalSignUrl}
                    alt="Principal Signature"
                    className="max-h-[26px] max-w-full object-contain"
                  />
                )}
              </div>
              <div className="w-full border-t border-slate-600 pt-1">
                <div className="font-bold text-slate-900 leading-tight">
                  {tx('Principal / Head', 'অধ্যক্ষ / প্রধান শিক্ষক')}
                </div>
                <div className="text-[8px] text-slate-500 truncate">
                  {principalDisplayName || tx('Signature & Seal', 'স্বাক্ষর ও সিল')}
                </div>
              </div>
            </div>
          </div>

          {/* Slim Single-Line Official Verification & Authenticity Footer */}
          {options.showVerification && (
            <div
              className={`pt-2 border-t flex flex-wrap sm:flex-nowrap print:flex-nowrap items-center justify-between gap-2 text-[8px] ${
                bw ? 'border-black/35 text-neutral-700' : 'border-slate-200 text-slate-500'
              }`}
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                {assets?.officialSealUrl && (
                  <img
                    src={assets.officialSealUrl}
                    alt="Official Seal"
                    className="w-[26px] h-[26px] object-contain shrink-0 opacity-90"
                  />
                )}
                <span className={`inline-flex items-center gap-1 font-bold ${accentText}`}>
                  <ShieldCheck className="w-3 h-3 shrink-0" />
                  {resultDoc.published
                    ? tx('Verified Transcript', 'যাচাইকৃত ট্রান্সক্রিপ্ট')
                    : tx('Draft Preview', 'খসড়া প্রিভিউ')}
                </span>
                <span className="text-slate-300">|</span>
                <span className="font-mono-num whitespace-nowrap">
                  <strong>{tx('SL:', 'ক্রমিক:')}</strong> {num(serialNo)}
                </span>
                <span className="text-slate-300">|</span>
                <span className="font-mono-num whitespace-nowrap">
                  <strong>{tx('Code:', 'কোড:')}</strong> {verificationCode}
                </span>
                <span className="text-slate-300">|</span>
                <span className="whitespace-nowrap">
                  <strong>{tx('Issued:', 'ইস্যু:')}</strong> {issueDate}
                </span>
              </div>

              <div className="text-[7.5px] text-slate-400 text-left sm:text-right print:text-right whitespace-nowrap">
                {tx(
                  'Computer-generated official academic transcript',
                  'কম্পিউটার জেনারেটেড অফিসিয়াল একাডেমিক ট্রান্সক্রিপ্ট'
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
