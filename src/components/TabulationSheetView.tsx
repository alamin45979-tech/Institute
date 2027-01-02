import React from 'react';
import { FileText, Trophy } from 'lucide-react';
import {
  formatClassShiftLabel,
  formatDateLocalized,
  localizeDigits,
  localizeExamTitle,
  type TranscriptAssets,
} from '../lib/transcriptUtils';
import type {
  ExamResultDoc,
  ExamResultSubjectCol,
  ExamStudentTabulationRow,
  Institute,
} from '../types/portal';

export type TabulationTemplateId =
  | 'classic'
  | 'register'
  | 'royal'
  | 'emerald'
  | 'detailed'
  | 'notice';

export type TabulationPaperSize = 'a4' | 'legal' | 'a3';
export type TabulationOrientation = 'landscape' | 'portrait';
export type TabulationDensity = 'compact' | 'normal';

export interface TabulationDisplayOptions {
  template: TabulationTemplateId;
  paperSize: TabulationPaperSize;
  orientation: TabulationOrientation;
  density: TabulationDensity;
  autoFitOnePage: boolean;
  tabLang: 'en' | 'bn';
  bnDigits: boolean;
  showGradeSummary: boolean;
  showSubjectStats: boolean;
  showSignatures: boolean;
  highlightTop3: boolean;
  showHeaderOnScreen: boolean;
}

export const DEFAULT_TABULATION_OPTS: TabulationDisplayOptions = {
  template: 'classic',
  paperSize: 'a4',
  orientation: 'landscape',
  density: 'compact',
  autoFitOnePage: true,
  tabLang: 'en',
  bnDigits: false,
  showGradeSummary: true,
  showSubjectStats: true,
  showSignatures: true,
  highlightTop3: true,
  showHeaderOnScreen: true,
};

export interface TabulationColumnMeta {
  kind: 'single' | 'combined';
  key: string;
  col: ExamResultSubjectCol;
  col2: ExamResultSubjectCol | null;
  label: string;
  shortLabel: string;
  codeLabel: string;
  fullMarks: number;
  isOptional: boolean;
}

export interface TabulationCellMeta {
  total: number;
  grade: string;
  passed: boolean;
  absent: boolean;
  subText?: string;
  graceApplied?: number;
}

export interface TabulationStudentMeta {
  gpa: number;
  letterGrade: string;
  passed: boolean;
  failedCount: number;
  absentCount: number;
  meritPosition: number;
  cells: Record<string, TabulationCellMeta>;
}

export interface TabulationStatsData {
  totalAppeared: number;
  passedCount: number;
  failedCount: number;
  passRate: number;
  highestTotal: number;
  aPlusCount: number;
  gradeCounts: Array<[string, number]>;
  colStats: Record<string, { highest: number; passed: number; failed: number; absent: number }>;
}

interface TemplateTheme {
  id: TabulationTemplateId;
  frame: string;
  headerWrap: string;
  titleColor: string;
  subColor: string;
  badgeBg: string;
  theadBg: string;
  theadText: string;
  borderColor: string;
  zebraRow: string;
  stickyOddBg: string;
  summaryBox: string;
  accentRule: string;
  failBg: string;
  top1Bg: string;
  top2Bg: string;
  top3Bg: string;
  tfootBg: string;
}

const TEMPLATE_THEMES: Record<TabulationTemplateId, TemplateTheme> = {
  classic: {
    id: 'classic',
    frame: 'border-2 border-[#0f4c5c]/25 print:border-[#0f4c5c]',
    headerWrap: 'bg-[#f4f8f9] border-b-2 border-[#0f4c5c]',
    titleColor: 'text-[#0f4c5c]',
    subColor: 'text-slate-600',
    badgeBg: 'bg-[#0f4c5c] text-white',
    theadBg: 'bg-[#0f4c5c] text-white',
    theadText: 'text-white',
    borderColor: 'border-slate-300',
    zebraRow: 'bg-slate-50/70',
    stickyOddBg: 'bg-[#f8fafc]',
    summaryBox: 'bg-white border-slate-300',
    accentRule: 'border-[#b48a3e]',
    failBg: 'bg-rose-50',
    top1Bg: 'bg-amber-50/80',
    top2Bg: 'bg-slate-100/80',
    top3Bg: 'bg-orange-50/60',
    tfootBg: 'bg-[#f0f7f8]',
  },
  register: {
    id: 'register',
    frame: 'border-2 border-slate-900',
    headerWrap: 'bg-white border-b-2 border-slate-900',
    titleColor: 'text-slate-950',
    subColor: 'text-slate-700',
    badgeBg: 'bg-white text-slate-950 border-2 border-slate-900',
    theadBg: 'bg-slate-100 text-slate-950',
    theadText: 'text-slate-950',
    borderColor: 'border-slate-700',
    zebraRow: 'bg-white',
    stickyOddBg: 'bg-white',
    summaryBox: 'bg-white border-slate-700',
    accentRule: 'border-slate-900',
    failBg: 'bg-slate-100',
    top1Bg: 'bg-white',
    top2Bg: 'bg-white',
    top3Bg: 'bg-white',
    tfootBg: 'bg-slate-100',
  },
  royal: {
    id: 'royal',
    frame: 'border-2 border-[#1e3a5f]',
    headerWrap: 'bg-[#1e3a5f] text-white border-b-4 border-[#b88b32]',
    titleColor: 'text-white',
    subColor: 'text-slate-200',
    badgeBg: 'bg-[#b88b32] text-white',
    theadBg: 'bg-[#26466d] text-white',
    theadText: 'text-white',
    borderColor: 'border-[#c8d2de]',
    zebraRow: 'bg-[#f6f8fc]',
    stickyOddBg: 'bg-[#f6f8fc]',
    summaryBox: 'bg-white/95 border-[#b88b32]/60',
    accentRule: 'border-[#b88b32]',
    failBg: 'bg-rose-50',
    top1Bg: 'bg-amber-50/90',
    top2Bg: 'bg-blue-50/60',
    top3Bg: 'bg-orange-50/60',
    tfootBg: 'bg-[#eef2f7]',
  },
  emerald: {
    id: 'emerald',
    frame: 'border-[3px] border-double border-[#0f5132]',
    headerWrap: 'bg-[#f2f9f5] border-b-2 border-[#0f5132]',
    titleColor: 'text-[#0f5132]',
    subColor: 'text-slate-700',
    badgeBg: 'bg-[#0f5132] text-white',
    theadBg: 'bg-[#146c43] text-white',
    theadText: 'text-white',
    borderColor: 'border-[#b7d6c6]',
    zebraRow: 'bg-[#f5faf7]',
    stickyOddBg: 'bg-[#f5faf7]',
    summaryBox: 'bg-white border-[#b7d6c6]',
    accentRule: 'border-[#b48a3e]',
    failBg: 'bg-rose-50',
    top1Bg: 'bg-amber-50/80',
    top2Bg: 'bg-emerald-50/70',
    top3Bg: 'bg-orange-50/60',
    tfootBg: 'bg-[#e8f5ee]',
  },
  detailed: {
    id: 'detailed',
    frame: 'border-2 border-[#1e293b]',
    headerWrap: 'bg-slate-50 border-b-2 border-[#1e293b]',
    titleColor: 'text-slate-900',
    subColor: 'text-slate-600',
    badgeBg: 'bg-slate-900 text-white',
    theadBg: 'bg-slate-800 text-white',
    theadText: 'text-white',
    borderColor: 'border-slate-400',
    zebraRow: 'bg-slate-50/75',
    stickyOddBg: 'bg-[#f8fafc]',
    summaryBox: 'bg-white border-slate-400',
    accentRule: 'border-slate-700',
    failBg: 'bg-rose-50',
    top1Bg: 'bg-amber-50/80',
    top2Bg: 'bg-slate-100/80',
    top3Bg: 'bg-orange-50/60',
    tfootBg: 'bg-slate-100',
  },
  notice: {
    id: 'notice',
    frame: 'border-2 border-[#1d4ed8]/30 print:border-[#1e3a8a]',
    headerWrap: 'bg-[#eff6ff] border-b-2 border-[#1d4ed8]',
    titleColor: 'text-[#1e3a8a]',
    subColor: 'text-slate-600',
    badgeBg: 'bg-[#1d4ed8] text-white',
    theadBg: 'bg-[#1e3a8a] text-white',
    theadText: 'text-white',
    borderColor: 'border-slate-300',
    zebraRow: 'bg-blue-50/35',
    stickyOddBg: 'bg-[#f8fafc]',
    summaryBox: 'bg-white border-blue-200',
    accentRule: 'border-[#1d4ed8]',
    failBg: 'bg-rose-50',
    top1Bg: 'bg-amber-50/90',
    top2Bg: 'bg-slate-100/90',
    top3Bg: 'bg-orange-50/70',
    tfootBg: 'bg-[#eff6ff]',
  },
};

export const TABULATION_TEMPLATE_OPTIONS: Array<{
  id: TabulationTemplateId;
  nameEn: string;
  nameBn: string;
  descEn: string;
  descBn: string;
  outer: string;
  bar: string;
  accent: string;
  tint: string;
}> = [
  {
    id: 'classic',
    nameEn: 'Board Classic',
    nameBn: 'বোর্ড ক্লাসিক',
    descEn: 'Teal bordered grid',
    descBn: 'টিল বর্ডার ও গ্রিড',
    outer: 'border-2 border-[#0f4c5c]',
    bar: 'bg-[#0f4c5c]',
    accent: 'bg-[#b48a3e]',
    tint: 'bg-[#f4f8f9]',
  },
  {
    id: 'register',
    nameEn: 'Ink-Saver B&W',
    nameBn: 'সাদাকালো রেজিস্টার',
    descEn: 'Photocopy & ledger',
    descBn: 'ফটোকপি ও খাতা বাঁধাই',
    outer: 'border-2 border-slate-900',
    bar: 'bg-slate-200',
    accent: 'bg-slate-900',
    tint: 'bg-white',
  },
  {
    id: 'royal',
    nameEn: 'Royal Navy',
    nameBn: 'রয়্যাল নেভি',
    descEn: 'Executive gold rule',
    descBn: 'নেভি ও সোনালি লাইন',
    outer: 'border-2 border-[#1e3a5f]',
    bar: 'bg-[#1e3a5f]',
    accent: 'bg-[#b88b32]',
    tint: 'bg-[#f6f8fc]',
  },
  {
    id: 'emerald',
    nameEn: 'Emerald Heritage',
    nameBn: 'এমেরাল্ড হেরিটেজ',
    descEn: 'Green double frame',
    descBn: 'সবুজ ডাবল ফ্রেম',
    outer: 'border-2 border-double border-[#0f5132]',
    bar: 'bg-[#146c43]',
    accent: 'bg-[#b48a3e]',
    tint: 'bg-[#f2f9f5]',
  },
  {
    id: 'detailed',
    nameEn: 'CQ / MCQ / PR',
    nameBn: 'বিস্তারিত (লিখিত/MCQ)',
    descEn: 'Full board split',
    descBn: 'লিখিত/নৈর্ব্যক্তিক/ব্যব.',
    outer: 'border-2 border-slate-800',
    bar: 'bg-slate-800',
    accent: 'bg-slate-500',
    tint: 'bg-slate-50',
  },
  {
    id: 'notice',
    nameEn: 'Notice Board',
    nameBn: 'নোটিশ বোর্ড',
    descEn: '1-page result list',
    descBn: '১-পেজ সংক্ষিপ্ত তালিকা',
    outer: 'border-2 border-[#1e3a8a]',
    bar: 'bg-[#1d4ed8]',
    accent: 'bg-sky-400',
    tint: 'bg-[#eff6ff]',
  },
];

interface TabulationSheetViewProps {
  institute: Institute;
  resultDoc: ExamResultDoc;
  rows: ExamStudentTabulationRow[];
  columns: TabulationColumnMeta[];
  metaByStudent: Map<string, TabulationStudentMeta>;
  stats: TabulationStatsData;
  assets: TranscriptAssets;
  options: TabulationDisplayOptions;
  showMobileSubjects: boolean;
  onSelectStudent: (row: ExamStudentTabulationRow) => void;
  getFailedCountFallback: (row: ExamStudentTabulationRow) => number;
  sheetRef?: React.RefObject<HTMLDivElement | null>;
}

export const TabulationSheetView: React.FC<TabulationSheetViewProps> = ({
  institute,
  resultDoc,
  rows,
  columns,
  metaByStudent,
  stats,
  assets,
  options,
  showMobileSubjects,
  onSelectStudent,
  getFailedCountFallback,
  sheetRef,
}) => {
  const theme = TEMPLATE_THEMES[options.template];
  const isBn = options.tabLang === 'bn';
  const useBnDigits = options.bnDigits;
  const isCompact = options.density === 'compact';
  const isNotice = options.template === 'notice';
  const isDetailed = options.template === 'detailed';
  const isRoyal = options.template === 'royal';
  const isRegister = options.template === 'register';

  const t = (en: string, bn: string) => (isBn ? bn : en);
  const fmt = (val: string | number) => localizeDigits(String(val), useBnDigits);
  const scaleLabel = resultDoc.gradingScale === 'cgpa4' ? 'CGPA (4.00)' : 'GPA (5.00)';

  const rawCols = resultDoc.subjectColumns;
  const hasAnyCt = rows.some((r) => rawCols.some((c) => (r.subjects[c.subjectId]?.ctMark || 0) > 0));
  const hasAnyPractical = rows.some((r) =>
    rawCols.some((c) => (r.subjects[c.subjectId]?.practical || 0) > 0 || c.subjectType === 'Practical')
  );

  const cellPad = isCompact
    ? 'py-1 px-1.5 print:py-0.5 print:px-1'
    : 'py-2 px-2 print:py-1 print:px-1.5';
  const headPad = isCompact
    ? 'py-1.5 px-1.5 print:py-1 print:px-1'
    : 'py-2.5 px-2 print:py-1.5 print:px-1.5';
  const tableTextSize = isDetailed
    ? 'text-[11px] print:text-[7.5px]'
    : isCompact
      ? 'text-[11.5px] print:text-[8.5px]'
      : 'text-[12.5px] print:text-[9.5px]';

  const getRankBadgeClass = (rank: number) => {
    if (!options.highlightTop3 || isRegister) return 'text-slate-700 font-bold';
    if (rank === 1) return 'bg-amber-100 text-amber-900 border border-amber-300 font-extrabold px-1.5 py-0.5 rounded';
    if (rank === 2) return 'bg-slate-200 text-slate-800 border border-slate-300 font-extrabold px-1.5 py-0.5 rounded';
    if (rank === 3) return 'bg-orange-100 text-orange-900 border border-orange-300 font-extrabold px-1.5 py-0.5 rounded';
    return 'text-slate-700 font-semibold';
  };

  const getRowBg = (idx: number, rank: number, passed: boolean) => {
    if (options.highlightTop3 && !isRegister && passed) {
      if (rank === 1) return theme.top1Bg;
      if (rank === 2) return theme.top2Bg;
      if (rank === 3) return theme.top3Bg;
    }
    return idx % 2 === 1 ? theme.zebraRow : 'bg-white';
  };

  const getStickyBg = (idx: number, rank: number, passed: boolean) => {
    if (options.highlightTop3 && !isRegister && passed) {
      if (rank === 1) return 'bg-amber-50';
      if (rank === 2) return 'bg-slate-100';
      if (rank === 3) return 'bg-orange-50';
    }
    return idx % 2 === 1 ? theme.stickyOddBg : 'bg-white';
  };

  const detailedSubColsCount = (_col: ExamResultSubjectCol) => {
    let n = 2; // WR + MCQ
    if (hasAnyPractical) n += 1;
    if (hasAnyCt) n += 1;
    n += 1; // Total
    return n;
  };

  const headerTitle =
    isNotice
      ? t('RESULT SUMMARY — NOTICE BOARD', 'ফলাফল সারসংক্ষেপ — নোটিশ বোর্ড')
      : isDetailed
        ? t('DETAILED TABULATION REGISTER', 'বিস্তারিত ট্যাবুলেশন রেজিস্টার')
        : t('OFFICIAL TABULATION SHEET', 'অফিসিয়াল ট্যাবুলেশন শিট');

  return (
    <div
      ref={sheetRef}
      className={`tabulation-print-page bg-white rounded-xl overflow-hidden print:rounded-none ${theme.frame} ${
        isCompact ? 'p-0 print:p-1.5' : 'p-0 print:p-2.5'
      }`}
    >
      {/* Official Template Header (Shown on Print/PDF always, and on Desktop Screen if enabled) */}
      <div
        className={`${options.showHeaderOnScreen ? 'hidden md:block print:block' : 'hidden print:block'} ${
          isCompact ? 'px-3 py-2.5 print:px-2 print:py-1.5' : 'px-4 py-3.5 print:px-3 print:py-2'
        } ${theme.headerWrap}`}
      >
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {institute.logoDataUrl && (
              <img
                src={institute.logoDataUrl}
                alt={institute.name}
                className={`${isCompact ? 'w-10 h-10 print:w-9 print:h-9' : 'w-12 h-12 print:w-10 print:h-10'} object-contain shrink-0 rounded ${
                  isRoyal ? 'bg-white p-0.5' : ''
                }`}
              />
            )}
            <div className="min-w-0">
              <div className={`${isCompact ? 'text-sm print:text-[13px]' : 'text-base print:text-sm'} font-extrabold leading-tight ${theme.titleColor}`}>
                {isBn && institute.nameBn ? institute.nameBn : institute.name}
              </div>
              <div className={`text-[11px] print:text-[8.5px] mt-0.5 ${theme.subColor}`}>
                {institute.address}
                {institute.code ? ` · ${t('Code / EIIN', 'কোড / EIIN')}: ${fmt(institute.code)}` : ''}
                {institute.phone ? ` · ${t('Phone', 'ফোন')}: ${fmt(institute.phone)}` : ''}
              </div>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className={`inline-block px-2.5 py-0.5 rounded text-[10.5px] print:text-[8.5px] font-bold tracking-wide uppercase ${theme.badgeBg}`}>
              {headerTitle}
            </div>
            <div className={`text-xs print:text-[9.5px] font-bold mt-1 ${isRoyal ? 'text-white' : 'text-slate-900'}`}>
              {localizeExamTitle(resultDoc.examTitle, isBn)} ({fmt(resultDoc.academicYear)})
            </div>
            <div className={`text-[10.5px] print:text-[8px] ${theme.subColor}`}>
              {formatClassShiftLabel(
                resultDoc.className,
                resultDoc.shift,
                resultDoc.section,
                undefined,
                isBn
              )}{' '}
              · {scaleLabel} · {t('Printed:', 'প্রিন্ট:')} {formatDateLocalized(new Date(), isBn, useBnDigits)}
            </div>
          </div>
        </div>

        {/* Summary KPI Strip inside Header */}
        <div className={`grid grid-cols-6 gap-1.5 ${isCompact ? 'mt-2 print:mt-1.5' : 'mt-2.5 print:mt-2'} text-center`}>
          {[
            [t('Appeared', 'অংশগ্রহণ'), fmt(stats.totalAppeared), 'text-slate-900'],
            [t('Passed', 'উত্তীর্ণ'), fmt(stats.passedCount), isRegister ? 'text-slate-900' : 'text-emerald-700'],
            [t('Failed', 'অনুত্তীর্ণ'), fmt(stats.failedCount), isRegister ? 'text-slate-900' : 'text-rose-700'],
            ['A+', fmt(stats.aPlusCount), isRegister ? 'text-slate-900' : 'text-[#0f4c5c]'],
            [t('Pass Rate', 'পাসের হার'), `${fmt(stats.passRate)}%`, isRegister ? 'text-slate-900' : 'text-[#2563eb]'],
            [t('Highest', 'সর্বোচ্চ'), fmt(stats.highestTotal), isRegister ? 'text-slate-900' : 'text-[#1e3a8a]'],
          ].map(([lbl, val, cls]) => (
            <div key={lbl} className={`border rounded px-1.5 py-0.5 print:py-0.5 ${theme.summaryBox}`}>
              <div className="text-[8.5px] print:text-[7px] font-semibold text-slate-500 uppercase leading-tight">
                {lbl}
              </div>
              <div className={`text-xs print:text-[9.5px] font-extrabold tabular-nums leading-tight ${cls}`}>
                {val}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Mobile Card View (Screen Only) */}
      <div className="md:hidden print:hidden divide-y divide-slate-200">
        {rows.map((row) => {
          const meta = metaByStudent.get(row.studentId);
          const effPassed = meta ? meta.passed : row.passed;
          const effGpa = meta ? meta.gpa : row.gpa;
          const effGrade = meta ? meta.letterGrade : row.letterGrade;
          const effRank = meta ? meta.meritPosition : row.meritPosition;
          const failedCount = meta ? meta.failedCount : getFailedCountFallback(row);
          return (
            <div key={row.studentId} className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono-num text-xs font-bold text-[#0f4c5c] shrink-0">
                      {t('Roll', 'রোল')} {fmt(row.roll)}
                    </span>
                    <span className="text-[15px] font-bold text-slate-900 truncate">{row.name}</span>
                    {options.highlightTop3 && effPassed && effRank >= 1 && effRank <= 3 && (
                      <Trophy
                        className={`w-3.5 h-3.5 shrink-0 ${
                          effRank === 1
                            ? 'text-amber-500'
                            : effRank === 2
                              ? 'text-slate-400'
                              : 'text-orange-500'
                        }`}
                      />
                    )}
                  </div>
                  <div className="text-xs text-slate-500 font-mono-num mt-1">
                    {fmt(row.studentCode)} · {row.group}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span
                    className={`inline-block px-2 py-0.5 rounded-md text-xs font-bold border ${
                      effPassed
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    {effPassed ? t('Pass', 'পাস') : t('Fail', 'ফেল')}
                  </span>
                  {failedCount > 0 && (
                    <div className="text-[11px] font-semibold text-rose-600 mt-0.5">
                      {fmt(failedCount)} {t('sub. fail', 'বিষয়ে ফেল')}
                    </div>
                  )}
                </div>
              </div>

              {showMobileSubjects && !isNotice && (
                <div className="grid grid-cols-2 gap-1.5">
                  {columns.map((col) => {
                    const cell = meta?.cells[col.key];
                    if (!cell) return null;
                    const isFailOrAb = cell.absent || !cell.passed;
                    return (
                      <div
                        key={col.key}
                        className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs ${
                          isFailOrAb
                            ? 'bg-rose-50 border-rose-200 text-rose-800'
                            : 'bg-slate-50/80 border-slate-200 text-slate-800'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold truncate leading-tight">
                            {col.shortLabel}
                            {col.isOptional ? '*' : ''}
                          </div>
                          {cell.subText && (
                            <div className="text-[10px] font-mono-num text-slate-500 leading-tight">
                              ({fmt(cell.subText)})
                            </div>
                          )}
                        </div>
                        <div className="text-right font-mono-num shrink-0 leading-tight">
                          {cell.absent ? (
                            <span className="font-bold text-rose-700">{t('AB', 'অনু.')}</span>
                          ) : (
                            <>
                              <span className="font-bold">{fmt(cell.total)}</span>{' '}
                              <span
                                className={`text-[10.5px] font-bold ${
                                  isFailOrAb ? 'text-rose-700' : 'text-slate-500'
                                }`}
                              >
                                {cell.grade}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono-num">
                  <span>
                    {t('Total', 'মোট')}:{' '}
                    <strong className="text-slate-900">
                      {fmt(row.totalObtained.toLocaleString('en-US'))}
                    </strong>
                  </span>
                  <span>
                    {resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA'}:{' '}
                    <strong className="text-[#1e3a8a]">
                      {fmt(effGpa.toFixed(2))} ({effGrade})
                    </strong>
                  </span>
                  {effRank > 0 && (
                    <span className={getRankBadgeClass(effRank)}>
                      {t(`Rank ${effRank}`, `মেধা ${fmt(effRank)}`)}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onSelectStudent(row)}
                  className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#0f4c5c] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{t('Marksheet', 'মার্কশীট')}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop Sticky-Column Table & Official Print/PDF Table */}
      <div className="hidden md:block print:block overflow-x-auto print:overflow-visible">
        {isDetailed ? (
          /* DETAILED BOARD-STYLE CQ / MCQ / PR TABLE */
          <table className={`w-full text-left border-collapse ${tableTextSize}`}>
            <thead>
              <tr className={`${theme.theadBg} border-b ${theme.borderColor}`}>
                <th
                  rowSpan={2}
                  className={`sticky left-0 z-20 print:static ${theme.theadBg} ${headPad} border-r ${theme.borderColor} text-center w-11`}
                >
                  {t('Roll', 'রোল')}
                </th>
                <th
                  rowSpan={2}
                  className={`sticky left-11 z-20 print:static ${theme.theadBg} ${headPad} border-r ${theme.borderColor} min-w-[140px] print:min-w-[100px]`}
                >
                  {t('Student', 'শিক্ষার্থী')}
                </th>
                {rawCols.map((col) => (
                  <th
                    key={col.subjectId}
                    colSpan={detailedSubColsCount(col)}
                    className={`py-1 px-1 text-center border-r ${theme.borderColor} leading-tight whitespace-nowrap`}
                    title={col.subjectName}
                  >
                    <div className="font-bold">
                      {col.subjectCode}
                      {col.subjectType === 'Optional (4th)' ? '*' : ''}
                    </div>
                    <div className="text-[9px] print:text-[6.5px] opacity-85 truncate max-w-[110px] mx-auto">
                      {col.subjectName}
                    </div>
                  </th>
                ))}
                <th rowSpan={2} className={`${headPad} text-right border-r ${theme.borderColor} whitespace-nowrap`}>
                  {t('Total', 'মোট')}
                </th>
                <th rowSpan={2} className={`${headPad} text-right border-r ${theme.borderColor} whitespace-nowrap`}>
                  {resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA'}
                </th>
                <th rowSpan={2} className={`${headPad} text-center border-r ${theme.borderColor} whitespace-nowrap`}>
                  {t('Grade', 'গ্রেড')}
                </th>
                <th rowSpan={2} className={`${headPad} text-center border-r ${theme.borderColor} whitespace-nowrap`}>
                  {t('Rank', 'মেধা')}
                </th>
                <th rowSpan={2} className={`${headPad} text-center whitespace-nowrap`}>
                  {t('Result', 'ফলাফল')}
                </th>
              </tr>
              <tr className={`${theme.theadBg} border-b ${theme.borderColor} text-[9px] print:text-[6.5px] opacity-95`}>
                {rawCols.map((col) => (
                  <React.Fragment key={`${col.subjectId}_sub`}>
                    <th className={`py-0.5 px-0.5 text-center border-r ${theme.borderColor}`}>{t('W', 'লি')}</th>
                    <th className={`py-0.5 px-0.5 text-center border-r ${theme.borderColor}`}>{t('M', 'নৈ')}</th>
                    {hasAnyPractical && (
                      <th className={`py-0.5 px-0.5 text-center border-r ${theme.borderColor}`}>{t('P', 'ব্য')}</th>
                    )}
                    {hasAnyCt && (
                      <th className={`py-0.5 px-0.5 text-center border-r ${theme.borderColor}`}>CT</th>
                    )}
                    <th className={`py-0.5 px-0.5 text-center border-r ${theme.borderColor} font-bold`}>
                      {t('Tot', 'মোট')}
                    </th>
                  </React.Fragment>
                ))}
              </tr>
            </thead>
            <tbody className={`divide-y ${theme.borderColor}`}>
              {rows.map((row, idx) => {
                const meta = metaByStudent.get(row.studentId);
                const effPassed = meta ? meta.passed : row.passed;
                const effGpa = meta ? meta.gpa : row.gpa;
                const effGrade = meta ? meta.letterGrade : row.letterGrade;
                const effRank = meta ? meta.meritPosition : row.meritPosition;
                return (
                  <tr
                    key={row.studentId}
                    className={getRowBg(idx, effRank, effPassed)}
                  >
                    <td
                      className={`sticky left-0 z-10 print:static ${getStickyBg(idx, effRank, effPassed)} ${cellPad} text-center font-mono-num font-bold border-r ${theme.borderColor}`}
                    >
                      {fmt(row.roll)}
                    </td>
                    <td
                      className={`sticky left-11 z-10 print:static ${getStickyBg(idx, effRank, effPassed)} ${cellPad} border-r ${theme.borderColor} min-w-[140px] print:min-w-[100px]`}
                    >
                      <div className="font-semibold text-slate-900 leading-tight truncate">{row.name}</div>
                      <div className="text-[9.5px] print:text-[6.5px] text-slate-500 font-mono-num">
                        {fmt(row.studentCode)}
                      </div>
                    </td>
                    {rawCols.map((col) => {
                      const sub = row.subjects[col.subjectId];
                      if (!sub) {
                        return (
                          <React.Fragment key={col.subjectId}>
                            <td colSpan={detailedSubColsCount(col)} className={`text-center text-slate-300 border-r ${theme.borderColor}`}>
                              —
                            </td>
                          </React.Fragment>
                        );
                      }
                      const fail = sub.absent || !sub.passed;
                      return (
                        <React.Fragment key={col.subjectId}>
                          <td className={`py-1 px-0.5 text-center font-mono-num border-r ${theme.borderColor} ${fail ? theme.failBg : ''}`}>
                            {sub.absent ? '-' : fmt(sub.written)}
                          </td>
                          <td className={`py-1 px-0.5 text-center font-mono-num border-r ${theme.borderColor} ${fail ? theme.failBg : ''}`}>
                            {sub.absent ? '-' : fmt(sub.mcq)}
                          </td>
                          {hasAnyPractical && (
                            <td className={`py-1 px-0.5 text-center font-mono-num border-r ${theme.borderColor} ${fail ? theme.failBg : ''}`}>
                              {sub.absent ? '-' : sub.practical > 0 ? fmt(sub.practical) : '-'}
                            </td>
                          )}
                          {hasAnyCt && (
                            <td className={`py-1 px-0.5 text-center font-mono-num border-r ${theme.borderColor} ${fail ? theme.failBg : ''}`}>
                              {sub.absent ? '-' : (sub.ctMark || 0) > 0 ? fmt(sub.ctMark || 0) : '-'}
                            </td>
                          )}
                          <td
                            className={`py-1 px-0.5 text-center font-mono-num font-bold border-r ${theme.borderColor} ${
                              fail ? `${theme.failBg} text-rose-700` : 'text-slate-900'
                            }`}
                          >
                            {sub.absent ? t('AB', 'অনু.') : fmt(sub.total)}
                          </td>
                        </React.Fragment>
                      );
                    })}
                    <td className={`${cellPad} text-right font-mono-num font-bold border-r ${theme.borderColor}`}>
                      {fmt(row.totalObtained)}
                    </td>
                    <td className={`${cellPad} text-right font-mono-num font-bold text-[#1e3a8a] border-r ${theme.borderColor}`}>
                      {fmt(effGpa.toFixed(2))}
                    </td>
                    <td className={`${cellPad} text-center font-bold border-r ${theme.borderColor} ${effGrade === 'F' ? 'text-rose-700' : 'text-emerald-800'}`}>
                      {effGrade}
                    </td>
                    <td className={`${cellPad} text-center font-mono-num border-r ${theme.borderColor}`}>
                      {effRank > 0 ? fmt(effRank) : '—'}
                    </td>
                    <td className={`${cellPad} text-center font-bold ${effPassed ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {effPassed ? t('P', 'পাস') : t('F', 'ফেল')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : isNotice ? (
          /* COMPACT 1-PAGE NOTICE BOARD SUMMARY LIST */
          <table className={`w-full text-left border-collapse ${tableTextSize}`}>
            <thead>
              <tr className={`${theme.theadBg} border-b ${theme.borderColor}`}>
                <th className={`${headPad} text-center border-r ${theme.borderColor} w-16`}>{t('Roll', 'রোল')}</th>
                <th className={`${headPad} border-r ${theme.borderColor}`}>{t('Student ID', 'শিক্ষার্থী আইডি')}</th>
                <th className={`${headPad} border-r ${theme.borderColor}`}>{t('Student Name', 'শিক্ষার্থীর নাম')}</th>
                <th className={`${headPad} text-center border-r ${theme.borderColor}`}>{t('Group', 'গ্রুপ')}</th>
                <th className={`${headPad} text-right border-r ${theme.borderColor}`}>{t('Total Marks', 'মোট নম্বর')}</th>
                <th className={`${headPad} text-right border-r ${theme.borderColor}`}>
                  {resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA'}
                </th>
                <th className={`${headPad} text-center border-r ${theme.borderColor}`}>{t('Grade', 'গ্রেড')}</th>
                <th className={`${headPad} text-center border-r ${theme.borderColor}`}>{t('Merit Rank', 'মেধাক্রম')}</th>
                <th className={`${headPad} text-center border-r ${theme.borderColor}`}>{t('Status', 'ফলাফল')}</th>
                <th className={`print:hidden ${headPad} text-right`}>{t('Action', 'অ্যাকশন')}</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${theme.borderColor}`}>
              {rows.map((row, idx) => {
                const meta = metaByStudent.get(row.studentId);
                const effPassed = meta ? meta.passed : row.passed;
                const effGpa = meta ? meta.gpa : row.gpa;
                const effGrade = meta ? meta.letterGrade : row.letterGrade;
                const effRank = meta ? meta.meritPosition : row.meritPosition;
                const failedCount = meta ? meta.failedCount : getFailedCountFallback(row);
                return (
                  <tr key={row.studentId} className={getRowBg(idx, effRank, effPassed)}>
                    <td className={`${cellPad} text-center font-mono-num font-bold text-[#0f4c5c] border-r ${theme.borderColor}`}>
                      {fmt(row.roll)}
                    </td>
                    <td className={`${cellPad} font-mono-num text-slate-600 border-r ${theme.borderColor}`}>
                      {fmt(row.studentCode)}
                    </td>
                    <td className={`${cellPad} font-semibold text-slate-900 border-r ${theme.borderColor}`}>
                      {row.name}
                    </td>
                    <td className={`${cellPad} text-center text-slate-600 border-r ${theme.borderColor}`}>
                      {row.group || '—'}
                    </td>
                    <td className={`${cellPad} text-right font-mono-num font-bold border-r ${theme.borderColor}`}>
                      {fmt(row.totalObtained)} / {fmt(row.totalFull)}
                    </td>
                    <td className={`${cellPad} text-right font-mono-num font-bold text-[#1e3a8a] border-r ${theme.borderColor}`}>
                      {fmt(effGpa.toFixed(2))}
                    </td>
                    <td className={`${cellPad} text-center border-r ${theme.borderColor}`}>
                      <span
                        className={`inline-block min-w-[28px] px-1.5 py-0.5 rounded font-bold ${
                          effGrade === 'F'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        }`}
                      >
                        {effGrade}
                      </span>
                    </td>
                    <td className={`${cellPad} text-center font-mono-num border-r ${theme.borderColor}`}>
                      {effRank > 0 ? <span className={getRankBadgeClass(effRank)}>{fmt(effRank)}</span> : '—'}
                    </td>
                    <td className={`${cellPad} text-center border-r ${theme.borderColor}`}>
                      <span className={`font-bold ${effPassed ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {effPassed ? t('Pass', 'পাস') : t('Fail', 'ফেল')}
                      </span>
                      {failedCount > 0 && (
                        <span className="ml-1 text-[10px] print:text-[7.5px] text-rose-600 font-semibold">
                          ({fmt(failedCount)} {t('sub', 'বি.')})
                        </span>
                      )}
                    </td>
                    <td className={`print:hidden ${cellPad} text-right whitespace-nowrap`}>
                      <button
                        type="button"
                        onClick={() => onSelectStudent(row)}
                        className="h-7 inline-flex items-center gap-1 px-2.5 rounded-lg bg-[#ecfeff] border border-[#0f4c5c]/25 text-[#0f4c5c] hover:bg-[#cffafe] text-xs font-semibold cursor-pointer"
                      >
                        <FileText className="w-3 h-3" />
                        <span>{t('Marksheet', 'মার্কশীট')}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          /* STANDARD SUBJECT MATRIX (Classic / Ink-Saver Register / Royal Navy / Emerald Heritage) */
          <table className={`w-full text-left border-collapse ${tableTextSize}`}>
            <thead>
              <tr className={`${theme.theadBg} border-b ${theme.borderColor}`}>
                <th
                  className={`sticky left-0 z-20 print:static ${theme.theadBg} ${headPad} border-r ${theme.borderColor} text-center w-12`}
                >
                  {t('Roll', 'রোল')}
                </th>
                <th
                  className={`sticky left-12 z-20 print:static ${theme.theadBg} ${headPad} border-r ${theme.borderColor} min-w-[155px] print:min-w-[115px] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.14)] print:shadow-none`}
                >
                  {t('Student', 'শিক্ষার্থী')}
                </th>
                {columns.map((col) => (
                  <th
                    key={col.key}
                    className={`${headPad} text-center whitespace-nowrap border-r ${theme.borderColor} leading-tight`}
                    title={`${col.label} (${col.codeLabel} · ${col.fullMarks})`}
                  >
                    <div className="font-bold">
                      {col.shortLabel}
                      {col.isOptional ? '*' : ''}
                    </div>
                    <div className={`text-[9.5px] print:text-[7px] font-medium mt-0.5 ${isRegister ? 'text-slate-600' : 'opacity-80'}`}>
                      {fmt(col.codeLabel)} · {fmt(col.fullMarks)}
                    </div>
                  </th>
                ))}
                <th className={`${headPad} text-right border-r ${theme.borderColor} whitespace-nowrap`}>
                  {t('Total', 'মোট')}
                </th>
                <th className={`${headPad} text-right border-r ${theme.borderColor} whitespace-nowrap`}>
                  {resultDoc.gradingScale === 'cgpa4' ? 'CGPA' : 'GPA'}
                </th>
                <th className={`${headPad} text-center border-r ${theme.borderColor} whitespace-nowrap`}>
                  {t('Grade', 'গ্রেড')}
                </th>
                <th className={`${headPad} text-center border-r ${theme.borderColor} whitespace-nowrap`}>
                  {t('Rank', 'মেধা')}
                </th>
                <th className={`${headPad} text-center border-r ${theme.borderColor} print:border-r-0 whitespace-nowrap`}>
                  {t('Result', 'ফলাফল')}
                </th>
                <th className={`print:hidden ${headPad} text-right whitespace-nowrap`}>
                  {t('Action', 'অ্যাকশন')}
                </th>
              </tr>
            </thead>
            <tbody className={`divide-y ${theme.borderColor}`}>
              {rows.map((row, idx) => {
                const meta = metaByStudent.get(row.studentId);
                const effPassed = meta ? meta.passed : row.passed;
                const effGpa = meta ? meta.gpa : row.gpa;
                const effGrade = meta ? meta.letterGrade : row.letterGrade;
                const effRank = meta ? meta.meritPosition : row.meritPosition;
                const failedCount = meta ? meta.failedCount : getFailedCountFallback(row);
                return (
                  <tr key={row.studentId} className={`${getRowBg(idx, effRank, effPassed)} hover:bg-[#ecfeff]/40`}>
                    <td
                      className={`sticky left-0 z-10 print:static ${getStickyBg(idx, effRank, effPassed)} ${cellPad} font-mono-num font-bold text-[#0f4c5c] text-center border-r ${theme.borderColor}`}
                    >
                      {fmt(row.roll)}
                    </td>
                    <td
                      className={`sticky left-12 z-10 print:static ${getStickyBg(idx, effRank, effPassed)} ${cellPad} min-w-[155px] print:min-w-[115px] border-r ${theme.borderColor} shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)] print:shadow-none`}
                    >
                      <div className="font-semibold text-slate-900 leading-tight">{row.name}</div>
                      <div className="text-[10px] print:text-[7px] text-slate-500 font-mono-num mt-0.5">
                        {fmt(row.studentCode)}
                        {row.group && row.group !== 'Common' ? ` · ${row.group}` : ''}
                      </div>
                    </td>
                    {columns.map((col) => {
                      const cell = meta?.cells[col.key];
                      const isFailOrAb = Boolean(cell && (cell.absent || !cell.passed));
                      return (
                        <td
                          key={col.key}
                          className={`${cellPad} text-center font-mono-num whitespace-nowrap border-r ${theme.borderColor} ${
                            isFailOrAb ? theme.failBg : ''
                          }`}
                        >
                          {!cell ? (
                            <span className="text-slate-300">—</span>
                          ) : cell.absent ? (
                            <span className="text-rose-700 font-bold">{t('AB', 'অনু.')}</span>
                          ) : (
                            <div className="leading-tight">
                              <span
                                className={
                                  cell.passed
                                    ? 'text-slate-900 font-semibold'
                                    : isRegister
                                      ? 'text-slate-950 font-extrabold underline'
                                      : 'text-rose-700 font-bold'
                                }
                              >
                                {fmt(cell.total)}
                              </span>{' '}
                              <span
                                className={`text-[9.5px] print:text-[7px] font-semibold ${
                                  cell.passed ? 'text-slate-500' : 'text-rose-700'
                                }`}
                              >
                                ({cell.grade})
                              </span>
                              {cell.subText && !isCompact && (
                                <div className="text-[9px] print:text-[6.5px] text-slate-400">
                                  ({fmt(cell.subText)})
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                      );
                    })}
                    <td className={`${cellPad} text-right font-mono-num font-bold text-slate-900 border-r ${theme.borderColor}`}>
                      {fmt(row.totalObtained.toLocaleString('en-US'))}
                    </td>
                    <td className={`${cellPad} text-right font-mono-num font-bold ${isRegister ? 'text-slate-950' : 'text-[#1e3a8a]'} border-r ${theme.borderColor}`}>
                      {fmt(effGpa.toFixed(2))}
                    </td>
                    <td className={`${cellPad} text-center border-r ${theme.borderColor}`}>
                      <span
                        className={`inline-block min-w-[26px] px-1 py-0.5 rounded font-bold ${
                          isRegister
                            ? 'text-slate-950'
                            : effGrade === 'F'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        }`}
                      >
                        {effGrade}
                      </span>
                    </td>
                    <td className={`${cellPad} text-center font-mono-num border-r ${theme.borderColor}`}>
                      {effRank > 0 ? <span className={getRankBadgeClass(effRank)}>{fmt(effRank)}</span> : '—'}
                    </td>
                    <td className={`${cellPad} text-center border-r ${theme.borderColor} print:border-r-0`}>
                      <div className={`font-bold ${effPassed ? (isRegister ? 'text-slate-900' : 'text-emerald-700') : (isRegister ? 'text-slate-950 underline' : 'text-rose-700')}`}>
                        {effPassed ? t('Pass', 'পাস') : t('Fail', 'ফেল')}
                      </div>
                      {failedCount > 0 && (
                        <div className="text-[9.5px] print:text-[6.5px] font-semibold text-rose-600 leading-tight">
                          {fmt(failedCount)} {t('sub. fail', 'বিষয়ে ফেল')}
                        </div>
                      )}
                    </td>
                    <td className={`print:hidden ${cellPad} text-right whitespace-nowrap`}>
                      <button
                        type="button"
                        onClick={() => onSelectStudent(row)}
                        className="h-7 inline-flex items-center gap-1 px-2.5 rounded-lg bg-[#ecfeff] border border-[#0f4c5c]/25 text-[#0f4c5c] hover:bg-[#cffafe] text-xs font-semibold cursor-pointer"
                      >
                        <FileText className="w-3 h-3" />
                        <span>{t('Marksheet', 'মার্কশীট')}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>

            {/* Subject-wise Highest / Pass / Fail Summary Footer */}
            {options.showSubjectStats && (
              <tfoot className={`${theme.tfootBg} border-t-2 ${theme.borderColor} text-[10.5px] print:text-[7.5px]`}>
                <tr>
                  <td
                    colSpan={2}
                    className={`sticky left-0 z-10 print:static ${theme.tfootBg} py-1.5 px-2.5 font-bold text-slate-800 border-r ${theme.borderColor}`}
                  >
                    {t('Subject Stats (High / P / F)', 'বিষয়ভিত্তিক (সর্বোচ্চ / পাস / ফেল)')}
                  </td>
                  {columns.map((col) => {
                    const st = stats.colStats[col.key];
                    const failAb = st ? st.failed + st.absent : 0;
                    return (
                      <td
                        key={col.key}
                        className={`py-1 px-1 text-center font-mono-num border-r ${theme.borderColor} whitespace-nowrap`}
                      >
                        <div className="font-bold text-[#1e3a8a]">{fmt(st ? st.highest : 0)}</div>
                        <div className="text-[9px] print:text-[6.5px]">
                          <span className={isRegister ? 'text-slate-800 font-semibold' : 'text-emerald-700 font-semibold'}>
                            P:{fmt(st ? st.passed : 0)}
                          </span>{' '}
                          <span className={failAb > 0 ? (isRegister ? 'text-slate-950 font-bold' : 'text-rose-700 font-semibold') : 'text-slate-400'}>
                            F:{fmt(failAb)}
                          </span>
                        </div>
                      </td>
                    );
                  })}
                  <td
                    colSpan={5}
                    className={`py-1.5 px-2.5 text-right font-semibold text-slate-700 border-r ${theme.borderColor} print:border-r-0`}
                  >
                    {t('Pass Rate:', 'পাসের হার:')}{' '}
                    <span className={`${isRegister ? 'text-slate-950' : 'text-[#2563eb]'} font-bold font-mono-num`}>
                      {fmt(stats.passRate)}%
                    </span>{' '}
                    ({fmt(stats.passedCount)}/{fmt(stats.totalAppeared)})
                  </td>
                  <td className="print:hidden py-1.5 px-2 text-right text-[9.5px] text-slate-400">
                    * {t('4th sub.', '৪র্থ বিষয়')}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        )}
      </div>

      {/* Grade Distribution Summary Strip */}
      {options.showGradeSummary && stats.gradeCounts.length > 0 && (
        <div
          className={`hidden md:flex print:flex flex-wrap items-center justify-between gap-2 border-t ${theme.borderColor} ${
            isCompact ? 'px-3 py-1.5 print:px-2 print:py-1' : 'px-4 py-2 print:px-3 print:py-1.5'
          } bg-slate-50/70 text-[11px] print:text-[8px]`}
        >
          <span className="font-bold text-slate-700 uppercase tracking-wide">
            {t('Grade Summary:', 'গ্রেড সামারি:')}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {stats.gradeCounts.map(([grade, count]) => (
              <span
                key={grade}
                className={`px-2 py-0.5 rounded border font-mono-num font-bold ${
                  isRegister
                    ? 'bg-white border-slate-700 text-slate-950'
                    : grade === 'F'
                      ? 'bg-rose-50 border-rose-200 text-rose-700'
                      : 'bg-white border-slate-300 text-slate-800'
                }`}
              >
                {grade}: {fmt(count)}
              </span>
            ))}
          </div>
          <span className="text-slate-500 font-medium">
            {t('Total Students:', 'মোট শিক্ষার্থী:')} <strong>{fmt(stats.totalAppeared)}</strong>
          </span>
        </div>
      )}

      {/* Official Signature Footer (Screen Desktop + Print/PDF) */}
      {options.showSignatures && (
        <div
          className={`${options.showHeaderOnScreen ? 'hidden md:grid print:grid' : 'hidden print:grid'} grid-cols-3 gap-10 ${
            isCompact ? 'mt-4 pt-2 pb-3 px-6 print:mt-4 print:pb-1' : 'mt-6 pt-3 pb-4 px-8 print:mt-6 print:pb-2'
          }`}
        >
          <div className="text-center">
            <div className={`${isCompact ? 'h-8 print:h-7' : 'h-10 print:h-8'} flex items-end justify-center mb-1`}>
              {assets.teacherSignUrl && (
                <img
                  src={assets.teacherSignUrl}
                  alt="Class Teacher"
                  className="max-h-full max-w-[110px] object-contain"
                />
              )}
            </div>
            <div className={`border-t ${theme.accentRule} pt-1 text-[10.5px] print:text-[8.5px] font-bold text-slate-800`}>
              {t('Class Teacher', 'শ্রেণি শিক্ষক')}
            </div>
          </div>

          <div className="text-center">
            <div className={`${isCompact ? 'h-8 print:h-7' : 'h-10 print:h-8'} flex items-end justify-center mb-1`}>
              {assets.controllerSignUrl && (
                <img
                  src={assets.controllerSignUrl}
                  alt="Exam Controller"
                  className="max-h-full max-w-[110px] object-contain"
                />
              )}
            </div>
            <div className={`border-t ${theme.accentRule} pt-1 text-[10.5px] print:text-[8.5px] font-bold text-slate-800`}>
              {t('Exam Controller', 'পরীক্ষা নিয়ন্ত্রক')}
            </div>
          </div>

          <div className="text-center">
            <div className={`${isCompact ? 'h-8 print:h-7' : 'h-10 print:h-8'} flex items-end justify-center gap-2 mb-1`}>
              {assets.officialSealUrl && (
                <img
                  src={assets.officialSealUrl}
                  alt="Seal"
                  className="max-h-full max-w-[44px] object-contain opacity-90"
                />
              )}
              {assets.principalSignUrl && (
                <img
                  src={assets.principalSignUrl}
                  alt="Principal"
                  className="max-h-full max-w-[110px] object-contain"
                />
              )}
            </div>
            <div className={`border-t ${theme.accentRule} pt-1 text-[10.5px] print:text-[8.5px] font-bold text-slate-800`}>
              {t('Principal / Head of Institute', 'অধ্যক্ষ / প্রধান শিক্ষক')}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
