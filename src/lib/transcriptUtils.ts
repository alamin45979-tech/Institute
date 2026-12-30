import type {
  ExamResultDoc,
  ExamResultSubjectCol,
  ExamStudentSubjectBreakdown,
  ExamStudentTabulationRow,
  GradeRuleItem,
} from '../types/portal';

// -------------------- Bengali Digits --------------------
const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBengaliDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] || d);
}

export function localizeDigits(input: string | number, useBnDigits: boolean): string {
  return useBnDigits ? toBengaliDigits(input) : String(input);
}

// -------------------- Number in Words (English) --------------------
const EN_ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const EN_TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function intToEnWords(num: number): string {
  const n = Math.floor(Math.max(0, num));
  if (n === 0) return 'Zero';
  if (n < 20) return EN_ONES[n];
  if (n < 100) {
    return `${EN_TENS[Math.floor(n / 10)]}${n % 10 ? `-${EN_ONES[n % 10]}` : ''}`;
  }
  if (n < 1000) {
    return `${EN_ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${intToEnWords(n % 100)}` : ''}`;
  }
  if (n < 1000000) {
    return `${intToEnWords(Math.floor(n / 1000))} Thousand${n % 1000 ? ` ${intToEnWords(n % 1000)}` : ''}`;
  }
  return String(n);
}

export function numberToWordsEn(value: number): string {
  if (!Number.isFinite(value)) return 'Zero Only';
  const rounded = Number(value.toFixed(2));
  const intPart = Math.floor(Math.max(0, rounded));
  const fracStr = rounded.toFixed(2).split('.')[1] || '00';
  const trimmedFrac = fracStr.replace(/0+$/, '');
  if (!trimmedFrac) return `${intToEnWords(intPart)} Only`;
  const fracWords = trimmedFrac
    .split('')
    .map((d) => EN_ONES[Number(d)] || 'Zero')
    .join(' ');
  return `${intToEnWords(intPart)} Point ${fracWords} Only`;
}

// -------------------- Verification Checksum & URL --------------------
export function computeTranscriptVerificationCode(
  instituteId: string,
  resultDoc: ExamResultDoc,
  row: ExamStudentTabulationRow
): string {
  const marksDigest = resultDoc.subjectColumns
    .map((col) => {
      const sub = row.subjects[col.subjectId];
      if (!sub) return '';
      return `${col.subjectCode}:${sub.total}:${sub.absent ? 'A' : 'P'}`;
    })
    .filter(Boolean)
    .join('|');
  const seed = `${instituteId}|${resultDoc.resultId}|${row.studentId}|${row.totalObtained}|${row.gpa.toFixed(2)}|${row.letterGrade}|${marksDigest}`;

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

export function buildTranscriptSerial(
  instituteCode: string,
  academicYear: string,
  studentCode: string,
  roll: string,
  studentId: string
): string {
  const cleanCode = (instituteCode || 'INST').replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'INST';
  const cleanYear = (academicYear || '').replace(/[^0-9]/g, '').slice(-4) || '2026';
  const cleanStu = (studentCode || roll || studentId).replace(/[^A-Za-z0-9]/g, '').slice(-6);
  return `TR-${cleanCode}-${cleanYear}-${cleanStu}`;
}

export function buildVerifyUrl(params: {
  origin?: string;
  instituteCode: string;
  instituteName: string;
  serialNo: string;
  studentName: string;
  studentCode: string;
  roll: string;
  className: string;
  examTitle: string;
  totalObtained: number;
  totalFull: number;
  gpa: number;
  grade: string;
  passed: boolean;
  verifyCode: string;
  compact?: boolean;
}): string {
  const base =
    params.origin ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://institute-teal-five.vercel.app');
  const q = new URLSearchParams();
  q.set('verify', '1');
  q.set('eiin', params.instituteCode || '');
  q.set('sl', params.serialNo);
  q.set('id', params.studentCode);
  q.set('r', params.roll);
  q.set('t', `${params.totalObtained}/${params.totalFull}`);
  q.set('gpa', params.gpa.toFixed(2));
  q.set('g', params.grade);
  q.set('st', params.passed ? 'P' : 'F');
  q.set('vc', params.verifyCode);
  // Keep QR URL ultra-compact so low-version QR codes scan instantly even at 20mm print size!
  if (!params.compact) {
    q.set('inst', params.instituteName.slice(0, 48));
    q.set('n', params.studentName.slice(0, 36));
    q.set('c', params.className.slice(0, 20));
    q.set('ex', params.examTitle.slice(0, 32));
  }
  return `${base}/?${q.toString()}`;
}

// -------------------- Combined 1st & 2nd Paper Grouping --------------------
export interface SubjectDisplayRow {
  col: ExamResultSubjectCol;
  sub: ExamStudentSubjectBreakdown;
  groupKey?: string;
  groupLabel?: string;
  paperIndex?: 0 | 1;
  combined?: {
    total: number;
    fullMarks: number;
    grade: string;
    gpa: number;
    passed: boolean;
    absentAll: boolean;
  };
}

const PAPER_1_RE = /\b(1st|first|i)\s*(paper|part)?$/i;
const PAPER_2_RE = /\b(2nd|second|ii)\s*(paper|part)?$/i;

function stripPaperSuffix(name: string): { base: string; paper: 1 | 2 | null } {
  const trimmed = name.trim();
  if (PAPER_1_RE.test(trimmed)) {
    return { base: trimmed.replace(PAPER_1_RE, '').trim(), paper: 1 };
  }
  if (PAPER_2_RE.test(trimmed)) {
    return { base: trimmed.replace(PAPER_2_RE, '').trim(), paper: 2 };
  }
  return { base: trimmed, paper: null };
}

function gradeFromRules(pct: number, rules: GradeRuleItem[]): { grade: string; gpa: number; passed: boolean } {
  const sorted = [...rules].sort((a, b) => b.minPct - a.minPct);
  for (const r of sorted) {
    if (pct >= r.minPct) {
      return { grade: r.grade, gpa: r.point, passed: r.point > 0 && r.grade !== 'F' };
    }
  }
  return { grade: 'F', gpa: 0, passed: false };
}

export function buildCombinedDisplayRows(
  subjectRows: Array<{ col: ExamResultSubjectCol; sub: ExamStudentSubjectBreakdown }>,
  gradeRules: GradeRuleItem[],
  enabled: boolean
): SubjectDisplayRow[] {
  if (!enabled) {
    return subjectRows.map((x) => ({ col: x.col, sub: x.sub }));
  }

  const out: SubjectDisplayRow[] = [];
  const used = new Set<number>();

  for (let i = 0; i < subjectRows.length; i += 1) {
    if (used.has(i)) continue;
    const item = subjectRows[i];
    const parsed = stripPaperSuffix(item.col.subjectName);
    if (parsed.paper !== 1) {
      out.push({ col: item.col, sub: item.sub });
      used.add(i);
      continue;
    }

    // Look for matching 2nd paper
    const baseLower = parsed.base.toLowerCase();
    let partnerIdx = -1;
    for (let j = i + 1; j < subjectRows.length; j += 1) {
      if (used.has(j)) continue;
      const cand = stripPaperSuffix(subjectRows[j].col.subjectName);
      if (cand.paper === 2 && cand.base.toLowerCase() === baseLower) {
        partnerIdx = j;
        break;
      }
    }

    if (partnerIdx === -1) {
      out.push({ col: item.col, sub: item.sub });
      used.add(i);
      continue;
    }

    const p2 = subjectRows[partnerIdx];
    const fullTotal =
      (item.sub.fullMarks || item.col.fullMarks) + (p2.sub.fullMarks || p2.col.fullMarks);
    const combTotal =
      (item.sub.absent ? 0 : item.sub.total) + (p2.sub.absent ? 0 : p2.sub.total);
    const absentAll = item.sub.absent && p2.sub.absent;
    const pct = fullTotal > 0 ? (combTotal / fullTotal) * 100 : 0;
    const g = absentAll ? { grade: 'AB', gpa: 0, passed: false } : gradeFromRules(pct, gradeRules);
    const combined = {
      total: combTotal,
      fullMarks: fullTotal,
      grade: g.grade,
      gpa: g.gpa,
      passed: !absentAll && g.passed,
      absentAll,
    };
    const groupKey = `comb_${item.col.subjectId}_${p2.col.subjectId}`;

    out.push({
      col: item.col,
      sub: item.sub,
      groupKey,
      groupLabel: parsed.base,
      paperIndex: 0,
      combined,
    });
    out.push({
      col: p2.col,
      sub: p2.sub,
      groupKey,
      groupLabel: parsed.base,
      paperIndex: 1,
      combined,
    });
    used.add(i);
    used.add(partnerIdx);
  }
  return out;
}

// -------------------- Institute Digital Signatures & Seal --------------------
export interface TranscriptAssets {
  teacherSignUrl?: string;
  controllerSignUrl?: string;
  principalSignUrl?: string;
  officialSealUrl?: string;
}

function assetsKey(instituteId: string): string {
  return `ip_transcript_assets_v1_${instituteId}`;
}

export function loadTranscriptAssets(instituteId: string): TranscriptAssets {
  try {
    const raw = window.localStorage.getItem(assetsKey(instituteId));
    if (!raw) return {};
    return JSON.parse(raw) as TranscriptAssets;
  } catch {
    return {};
  }
}

export function saveTranscriptAssets(instituteId: string, assets: TranscriptAssets): void {
  try {
    window.localStorage.setItem(assetsKey(instituteId), JSON.stringify(assets));
  } catch {
    // Ignore storage quota issues
  }
}

export async function compressSignatureImage(
  file: File,
  maxWidth = 320,
  maxHeight = 130
): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file.'));
    el.src = dataUrl;
  });

  const ratio = Math.min(1, maxWidth / img.width, maxHeight / img.height);
  const w = Math.max(1, Math.round(img.width * ratio));
  const h = Math.max(1, Math.round(img.height * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  // Preserve PNG transparency for signatures and seals
  return canvas.toDataURL('image/png', 0.92);
}

// -------------------- Per-Student Conduct Ratings --------------------
export const CONDUCT_OPTIONS = [
  'Excellent',
  'Very Good',
  'Good',
  'Satisfactory',
  'Needs Improvement',
] as const;

export type ConductRating = (typeof CONDUCT_OPTIONS)[number] | '';

function conductKey(instituteId: string, resultId: string): string {
  return `ip_transcript_conduct_v1_${instituteId}_${resultId}`;
}

export function loadConductMap(
  instituteId: string,
  resultId: string
): Record<string, ConductRating> {
  try {
    const raw = window.localStorage.getItem(conductKey(instituteId, resultId));
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, ConductRating>;
  } catch {
    return {};
  }
}

export function saveConductMap(
  instituteId: string,
  resultId: string,
  map: Record<string, ConductRating>
): void {
  try {
    window.localStorage.setItem(conductKey(instituteId, resultId), JSON.stringify(map));
  } catch {
    // Ignore
  }
}
