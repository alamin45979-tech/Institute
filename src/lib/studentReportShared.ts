import * as XLSX from 'xlsx';
import { formatDateLocalized, localizeDigits } from './transcriptUtils';
import { transliterateEnToBn } from './inputValidation';
import type { StudentRecord } from '../types/portal';

export type StudentReportScreenId =
  | 'stu-rep-total'
  | 'stu-rep-gender'
  | 'stu-rep-religion'
  | 'stu-rep-list';

export interface SharedReportFilter {
  year: string;
  dept: string;
}

export interface ReportDrilldownPayload {
  year: string;
  dept?: string;
  className?: string;
  shift?: string;
  section?: string;
  group?: string;
  category?: string;
}

const FILTER_KEY_PREFIX = 'ip_stu_report_filter_v1_';
const DRILL_KEY_PREFIX = 'ip_stu_report_drill_v1_';

export function loadSharedReportFilter(instituteId: string): SharedReportFilter | null {
  try {
    const raw = window.localStorage.getItem(`${FILTER_KEY_PREFIX}${instituteId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SharedReportFilter>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      year: typeof parsed.year === 'string' ? parsed.year : '',
      dept: typeof parsed.dept === 'string' ? parsed.dept : '',
    };
  } catch {
    return null;
  }
}

export function saveSharedReportFilter(instituteId: string, filter: SharedReportFilter): void {
  try {
    window.localStorage.setItem(`${FILTER_KEY_PREFIX}${instituteId}`, JSON.stringify(filter));
  } catch {
    // Ignore storage quota errors
  }
}

export function syncSharedReportFilterYear(instituteId: string, nextActiveYear: string): void {
  try {
    const raw = window.localStorage.getItem(`${FILTER_KEY_PREFIX}${instituteId}`);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<SharedReportFilter>;
    window.localStorage.setItem(
      `${FILTER_KEY_PREFIX}${instituteId}`,
      JSON.stringify({
        year: nextActiveYear,
        dept: typeof parsed?.dept === 'string' ? parsed.dept : '',
      })
    );
  } catch {
    // Ignore storage errors
  }
}

export function saveReportDrilldown(instituteId: string, payload: ReportDrilldownPayload): void {
  try {
    window.sessionStorage.setItem(`${DRILL_KEY_PREFIX}${instituteId}`, JSON.stringify(payload));
  } catch {
    // Ignore quota errors
  }
}

export function consumeReportDrilldown(instituteId: string): ReportDrilldownPayload | null {
  try {
    const key = `${DRILL_KEY_PREFIX}${instituteId}`;
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    window.sessionStorage.removeItem(key);
    const parsed = JSON.parse(raw) as ReportDrilldownPayload;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export interface ReportKpiSnapshot {
  total: number;
  active: number;
  male: number;
  female: number;
  malePct: number;
  femalePct: number;
  islam: number;
  hinduism: number;
  christianity: number;
  buddhism: number;
  classesCount: number;
  sectionsCount: number;
}

export function computeReportKpis(students: StudentRecord[], yearFilter?: string): ReportKpiSnapshot {
  const scoped = yearFilter && yearFilter !== 'ALL'
    ? students.filter((s) => s.academicYear === yearFilter && s.status === 'active')
    : students.filter((s) => s.status === 'active');

  let male = 0;
  let female = 0;
  let islam = 0;
  let hinduism = 0;
  let christianity = 0;
  let buddhism = 0;
  const classSet = new Set<string>();
  const sectionSet = new Set<string>();

  for (const s of scoped) {
    const g = (s.gender || '').toLowerCase();
    if (g === 'male' || g === 'ছাত্র' || g === 'পুরুষ') male += 1;
    else if (g === 'female' || g === 'ছাত্রী' || g === 'মহিলা') female += 1;

    const r = (s.religion || '').toLowerCase();
    if (r.includes('islam') || r.includes('ইসলাম')) islam += 1;
    else if (r.includes('hindu') || r.includes('হিন্দু')) hinduism += 1;
    else if (r.includes('christ') || r.includes('খ্রিস্ট')) christianity += 1;
    else if (r.includes('buddh') || r.includes('বৌদ্ধ')) buddhism += 1;

    if (s.className) classSet.add(s.className);
    if (s.className && s.section) sectionSet.add(`${s.className}|||${s.shift || ''}|||${s.section}`);
  }

  const total = scoped.length;
  const malePct = total > 0 ? Math.round((male / total) * 100) : 0;
  const femalePct = total > 0 ? Math.round((female / total) * 100) : 0;

  return {
    total,
    active: total,
    male,
    female,
    malePct,
    femalePct,
    islam,
    hinduism,
    christianity,
    buddhism,
    classesCount: classSet.size,
    sectionsCount: sectionSet.size,
  };
}

export function cleanReportFileName(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9\u0980-\u09ff]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export interface OfficialExcelColumn {
  header: string;
  width?: number;
}

export function exportOfficialSummaryExcel(input: {
  filename: string;
  instituteName: string;
  title: string;
  subtitle: string;
  columns: OfficialExcelColumn[];
  rows: Array<Array<string | number>>;
  totalRow?: Array<string | number>;
}): void {
  const safeFile = input.filename.toLowerCase().endsWith('.xlsx')
    ? input.filename
    : `${input.filename}.xlsx`;
  const lastCol = Math.max(0, input.columns.length - 1);

  const sheetData: Array<Array<string | number>> = [
    [input.instituteName],
    [input.title],
    [input.subtitle],
    [],
    input.columns.map((c) => c.header),
    ...input.rows,
  ];
  if (input.totalRow) {
    sheetData.push(input.totalRow);
  }

  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  ws['!cols'] = input.columns.map((c) => ({ wch: c.width || 16 }));
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: lastCol } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: lastCol } },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Report');
  XLSX.writeFile(wb, safeFile);
}

export function formatOfficialPdfDate(date = new Date(), includeTime = false): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const d = String(date.getDate()).padStart(2, '0');
  const m = months[date.getMonth()] || 'Jan';
  const y = date.getFullYear();
  if (!includeTime) return `${d} ${m} ${y}`;
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${d} ${m} ${y}, ${hh}:${mm}`;
}

export function formatOfficialReportDate(
  date: Date,
  isBn: boolean,
  useBnDigits: boolean,
  includeTime = false
): string {
  const base = formatDateLocalized(date, isBn, useBnDigits);
  if (!includeTime) return base;
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${base}, ${localizeDigits(`${hh}:${mm}`, useBnDigits)}`;
}

const BN_VALUE_MAP: Record<string, Record<string, string>> = {
  gender: {
    male: 'ছেলে',
    boy: 'ছেলে',
    boys: 'ছেলে',
    female: 'মেয়ে',
    girl: 'মেয়ে',
    girls: 'মেয়ে',
    other: 'অন্যান্য',
  },
  religion: {
    islam: 'ইসলাম',
    muslim: 'ইসলাম',
    hinduism: 'হিন্দু',
    hindu: 'হিন্দু',
    christianity: 'খ্রিস্টান',
    christian: 'খ্রিস্টান',
    buddhism: 'বৌদ্ধ',
    buddhist: 'বৌদ্ধ',
    other: 'অন্যান্য',
  },
  className: {
    play: 'প্লে',
    'play group': 'প্লে',
    nursery: 'নার্সারি',
    kg: 'কেজি',
    'kg-1': 'কেজি-১',
    'kg-2': 'কেজি-২',
    one: '১ম',
    'class 1': '১ম',
    'class one': '১ম',
    '1': '১ম',
    two: '২য়',
    'class 2': '২য়',
    'class two': '২য়',
    '2': '২য়',
    three: '৩য়',
    'class 3': '৩য়',
    'class three': '৩য়',
    '3': '৩য়',
    four: '৪র্থ',
    'class 4': '৪র্থ',
    'class four': '৪র্থ',
    '4': '৪র্থ',
    five: '৫ম',
    'class 5': '৫ম',
    'class five': '৫ম',
    '5': '৫ম',
    six: '৬ষ্ঠ',
    'class 6': '৬ষ্ঠ',
    'class six': '৬ষ্ঠ',
    '6': '৬ষ্ঠ',
    seven: '৭ম',
    'class 7': '৭ম',
    'class seven': '৭ম',
    '7': '৭ম',
    eight: '৮ম',
    'class 8': '৮ম',
    'class eight': '৮ম',
    '8': '৮ম',
    nine: '৯ম',
    'class 9': '৯ম',
    'class nine': '৯ম',
    '9': '৯ম',
    ten: '১০ম',
    'class 10': '১০ম',
    'class ten': '১০ম',
    '10': '১০ম',
    eleven: '১১শ',
    'class 11': '১১শ',
    'class eleven': '১১শ',
    '11': '১১শ',
    'hsc 1st': '১১শ',
    'hsc 1st year': '১১শ',
    twelve: '১২শ',
    'class 12': '১২শ',
    'class twelve': '১২শ',
    '12': '১২শ',
    'hsc 2nd': '১২শ',
    'hsc 2nd year': '১২শ',
    unassigned: 'অনির্ধারিত',
  },
  shift: {
    morning: 'প্রভাতী',
    day: 'দিবা',
    evening: 'সান্ধ্যকালীন',
    noon: 'মধ্যাহ্ন',
    general: 'সাধারণ',
    night: 'নৈশ',
  },
  section: {
    a: 'এ',
    b: 'বি',
    c: 'সি',
    d: 'ডি',
    e: 'ই',
    f: 'এফ',
    g: 'জি',
    h: 'এইচ',
    science: 'বিজ্ঞান',
    commerce: 'ব্যবসায় শিক্ষা',
    'business studies': 'ব্যবসায় শিক্ষা',
    arts: 'মানবিক',
    humanities: 'মানবিক',
    general: 'সাধারণ',
    common: 'সাধারণ',
  },
  department: {
    school: 'স্কুল',
    college: 'কলেজ',
    madrasah: 'মাদরাসা',
    madrasa: 'মাদরাসা',
    primary: 'প্রাথমিক',
    kindergarten: 'কিন্ডারগার্টেন',
    secondary: 'মাধ্যমিক',
    'higher secondary': 'উচ্চ মাধ্যমিক',
    'english version': 'ইংরেজি ভার্সন',
    'bangla version': 'বাংলা ভার্সন',
    all: 'সব',
  },
  group: {
    science: 'বিজ্ঞান',
    commerce: 'ব্যবসায় শিক্ষা',
    'business studies': 'ব্যবসায় শিক্ষা',
    arts: 'মানবিক',
    humanities: 'মানবিক',
    general: 'সাধারণ',
    vocational: 'ভোকেশনাল',
    none: 'সাধারণ',
  },
  studentType: {
    regular: 'নিয়মিত',
    irregular: 'অনিয়মিত',
    new: 'নতুন',
    old: 'পুরাতন',
    transfer: 'বদলি',
  },
  residentialType: {
    resident: 'আবাসিক',
    residential: 'আবাসিক',
    'non-resident': 'অনাবাসিক',
    'non resident': 'অনাবাসিক',
    'day scholar': 'অনাবাসিক',
    'day care': 'ডে-কেয়ার',
  },
  category: {
    general: 'সাধারণ',
    scholarship: 'বৃত্তিপ্রাপ্ত',
    stipend: 'উপবৃত্তি',
    orphan: 'এতিম',
    'freedom fighter': 'মুক্তিযোদ্ধা',
    disabled: 'প্রতিবন্ধী',
    minor: 'ক্ষুদ্র নৃ-গোষ্ঠী',
  },
  nationality: {
    bangladeshi: 'বাংলাদেশী',
    bangladesh: 'বাংলাদেশী',
  },
  maritalStatus: {
    single: 'অবিবাহিত',
    unmarried: 'অবিবাহিত',
    married: 'বিবাহিত',
  },
  guardianRelationship: {
    father: 'পিতা',
    mother: 'মাতা',
    brother: 'ভাই',
    sister: 'বোন',
    uncle: 'চাচা/মামা',
    aunt: 'চাচী/মামী',
    grandfather: 'দাদা/নানা',
    grandmother: 'দাদী/নানী',
    self: 'নিজ',
    other: 'অন্যান্য',
  },
  vaccinated: {
    yes: 'হ্যাঁ',
    no: 'না',
  },
};

export function translateReportValueToBn(
  kind: keyof typeof BN_VALUE_MAP,
  raw: string
): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // Already contains Bangla characters
  if (/[\u0980-\u09FF]/.test(trimmed)) return trimmed;
  const key = trimmed.toLowerCase().replace(/\s+/g, ' ');
  const exact = BN_VALUE_MAP[kind]?.[key];
  if (exact) return exact;
  // Support combined strings like "Six - Morning" or "Class 6"
  if (kind === 'className' && /^class\s+/i.test(trimmed)) {
    const rest = trimmed.replace(/^class\s+/i, '').trim().toLowerCase();
    if (BN_VALUE_MAP.className[rest]) return BN_VALUE_MAP.className[rest];
  }
  return transliterateEnToBn(trimmed) || trimmed;
}

export function translateSummaryCellToBn(
  colKey: string,
  raw: string | number,
  useBnDigits: boolean
): string {
  const str = String(raw ?? '');
  if (!str) return '';
  if (
    colKey === 'className' ||
    colKey === 'shift' ||
    colKey === 'section' ||
    colKey === 'department' ||
    colKey === 'group' ||
    colKey === 'category' ||
    colKey === 'gender' ||
    colKey === 'religion'
  ) {
    return localizeDigits(translateReportValueToBn(colKey, str), useBnDigits);
  }
  return localizeDigits(str, useBnDigits);
}

export async function exportOfficialSummaryPdf(input: {
  filename: string;
  instituteName: string;
  instituteAddress?: string;
  instituteContact?: string;
  logoUrl?: string;
  title: string;
  subtitle: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  numericCols?: number[];
  totalRow?: Array<string | number>;
  orientation?: 'portrait' | 'landscape';
  isBangla?: boolean;
  bnDigits?: boolean;
}): Promise<void> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import('html2canvas-pro'),
    import('jspdf'),
  ]);

  const isBn = Boolean(input.isBangla);
  const useBnDigits = Boolean(input.bnDigits);
  const orientation = input.orientation || 'portrait';
  const pageWidthPx = orientation === 'landscape' ? 1122 : 794;
  const pageHeightPx = orientation === 'landscape' ? 794 : 1123;
  const rowsPerPage = orientation === 'landscape' ? 16 : 26;
  const numSet = new Set(input.numericCols || []);
  const esc = (v: unknown) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const printedAt = formatOfficialReportDate(new Date(), isBn, useBnDigits, true);

  const chunks: Array<Array<Array<string | number>>> = [];
  if (input.rows.length === 0) {
    chunks.push([]);
  } else {
    for (let i = 0; i < input.rows.length; i += rowsPerPage) {
      chunks.push(input.rows.slice(i, i + rowsPerPage));
    }
  }

  const thHtml = input.headers
    .map(
      (h, i) =>
        `<th style="border:1px solid #0f5f57;padding:7px 9px;font-size:10.5px;font-weight:700;color:#fff;background:#075a54;white-space:nowrap;word-break:keep-all;text-align:${
          numSet.has(i) ? 'center' : 'left'
        };">${esc(h)}</th>`
    )
    .join('');

  const logoBlock = input.logoUrl
    ? `<img src="${esc(input.logoUrl)}" crossorigin="anonymous" style="width:54px;height:54px;object-fit:contain;border-radius:8px;flex-shrink:0;" />`
    : '';

  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-99999px';
  container.style.top = '0';
  container.style.width = `${pageWidthPx}px`;
  container.style.background = '#ffffff';
  container.style.color = '#12343a';
  container.style.fontFamily = "'Hind Siliguri', 'Noto Sans Bengali', 'Inter', sans-serif";
  container.style.boxSizing = 'border-box';
  document.body.appendChild(container);

  try {
    const pdf = new jsPDF({ orientation, unit: 'mm', format: 'a4', compress: true });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();

    for (let pIdx = 0; pIdx < chunks.length; pIdx += 1) {
      const chunk = chunks[pIdx];
      const isLast = pIdx === chunks.length - 1;

      const bodyHtml = chunk
        .map(
          (r, rIdx) => `
          <tr style="background:${rIdx % 2 === 1 ? '#eef8f5' : '#ffffff'};">
            ${r
              .map(
                (cell, i) =>
                  `<td style="border:1px solid #b9ddd5;padding:6px 9px;font-size:11px;color:#12343a;text-align:${
                    numSet.has(i) ? 'center' : 'left'
                  };font-weight:${numSet.has(i) ? '600' : '500'};">${esc(cell)}</td>`
              )
              .join('')}
          </tr>`
        )
        .join('');

      const totalHtml =
        isLast && input.totalRow
          ? `<tr style="background:#d8f3ec;">
              ${input.totalRow
                .map(
                  (cell, i) =>
                    `<td style="border:1px solid #0f5f57;padding:7px 9px;font-size:11.5px;color:#03312f;font-weight:800;text-align:${
                      numSet.has(i) ? 'center' : 'left'
                    };">${esc(cell)}</td>`
                )
                .join('')}
            </tr>`
          : '';

      container.innerHTML = `
        <div style="width:${pageWidthPx}px;min-height:${pageHeightPx}px;padding:28px 34px 22px;box-sizing:border-box;background:#ffffff;display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <div style="display:flex;align-items:center;justify-content:center;gap:14px;border-bottom:2.5px solid #075a54;padding-bottom:12px;margin-bottom:14px;">
              ${logoBlock}
              <div style="text-align:center;">
                <div style="font-size:21px;font-weight:800;color:#03312f;line-height:1.2;">${esc(input.instituteName)}</div>
                ${
                  input.instituteAddress
                    ? `<div style="font-size:11px;color:#4c726d;margin-top:2px;">${esc(input.instituteAddress)}</div>`
                    : ''
                }
                ${
                  input.instituteContact
                    ? `<div style="font-size:10px;color:#0b7369;margin-top:1px;font-weight:600;">${esc(input.instituteContact)}</div>`
                    : ''
                }
                <div style="font-size:14px;font-weight:700;color:#0f8f7f;margin-top:5px;">${esc(input.title)}</div>
                <div style="font-size:10.5px;color:#475569;margin-top:2px;">${esc(input.subtitle)}</div>
              </div>
            </div>
            <table style="width:100%;border-collapse:collapse;">
              <thead><tr>${thHtml}</tr></thead>
              <tbody>${bodyHtml}${totalHtml}</tbody>
            </table>
          </div>
          <div style="margin-top:28px;">
            ${
              isLast
                ? `<div style="display:flex;justify-content:space-between;padding:0 20px;margin-bottom:18px;font-size:11px;color:#1e293b;">
                    <div style="text-align:center;border-top:1px solid #475569;padding-top:5px;min-width:170px;font-weight:600;">
                      ${isBn ? 'প্রস্তুতকারী / শ্রেণি শিক্ষক' : 'Prepared By / Class Teacher'}
                    </div>
                    <div style="text-align:center;border-top:1px solid #475569;padding-top:5px;min-width:170px;font-weight:600;">
                      ${isBn ? 'প্রধান শিক্ষক / অধ্যক্ষ' : 'Headmaster / Principal'}
                    </div>
                  </div>`
                : ''
            }
            <div style="border-top:1px solid #cbd5e1;padding-top:6px;display:flex;justify-content:space-between;align-items:center;font-size:9.5px;color:#64748b;">
              <span>${isBn ? 'প্রিন্ট:' : 'Printed:'} ${esc(printedAt)}</span>
              <span style="font-weight:600;color:#075a54;">${isBn ? 'পৃষ্ঠা' : 'Page'} ${esc(localizeDigits(pIdx + 1, useBnDigits))} / ${esc(localizeDigits(chunks.length, useBnDigits))}</span>
            </div>
          </div>
        </div>
      `;

      const pageEl = container.firstElementChild as HTMLElement;
      const canvas = await html2canvas(pageEl, {
        scale: 3,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });
      const imgData = canvas.toDataURL('image/png');
      if (pIdx > 0) pdf.addPage();
      pdf.addImage(imgData, 'PNG', 0, 0, pageW, pageH, undefined, 'MEDIUM');
    }

    const safeFile = input.filename.toLowerCase().endsWith('.pdf')
      ? input.filename
      : `${input.filename}.pdf`;
    pdf.save(safeFile);
  } finally {
    document.body.removeChild(container);
  }
}

export interface StudentListPreset {
  id: string;
  en: string;
  bn: string;
  columns: string[];
}

export const STUDENT_LIST_PRESETS: StudentListPreset[] = [
  {
    id: 'office',
    en: 'Office / Board',
    bn: 'অফিস / বোর্ড',
    columns: [
      'studentCode',
      'name',
      'nameBn',
      'roll',
      'fatherName',
      'motherName',
      'dateOfBirth',
      'gender',
      'religion',
    ],
  },
  {
    id: 'contacts',
    en: 'Guardian Contacts',
    bn: 'অভিভাবক কন্টাক্ট',
    columns: ['roll', 'studentCode', 'name', 'guardianName', 'guardianPhone'],
  },
  {
    id: 'rollcall',
    en: 'Roll Call Sheet',
    bn: 'হাজিরা / রোল কল',
    columns: ['roll', 'studentCode', 'name', 'className', 'section', 'gender'],
  },
  {
    id: 'blood',
    en: 'Blood Group',
    bn: 'রক্তের গ্রুপ',
    columns: ['roll', 'name', 'bloodGroup', 'gender', 'guardianPhone'],
  },
  {
    id: 'photo',
    en: 'Photo Verify',
    bn: 'ছবিসহ ভেরিফাই',
    columns: ['photoUrl', 'studentCode', 'roll', 'name', 'nameBn', 'guardianPhone'],
  },
];
