import * as XLSX from 'xlsx';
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

export async function exportOfficialSummaryPdf(input: {
  filename: string;
  instituteName: string;
  instituteAddress?: string;
  logoUrl?: string;
  title: string;
  subtitle: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  numericCols?: number[];
  totalRow?: Array<string | number>;
  orientation?: 'portrait' | 'landscape';
  isBangla?: boolean;
}): Promise<void> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import('html2canvas-pro'),
    import('jspdf'),
  ]);

  const isBn = Boolean(input.isBangla);
  const orientation = input.orientation || 'portrait';
  const pageWidthPx = orientation === 'landscape' ? 1122 : 794;
  const numSet = new Set(input.numericCols || []);
  const esc = (v: unknown) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const now = new Date();
  const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(
    now.getMinutes()
  ).padStart(2, '0')}`;

  const thHtml = input.headers
    .map(
      (h, i) =>
        `<th style="border:1px solid #0f5f57;padding:7px 8px;font-size:11px;font-weight:700;color:#fff;background:#075a54;text-align:${
          numSet.has(i) ? 'center' : 'left'
        };">${esc(h)}</th>`
    )
    .join('');

  const bodyHtml = input.rows
    .map(
      (r, rIdx) => `
      <tr style="background:${rIdx % 2 === 1 ? '#eef8f5' : '#ffffff'};">
        ${r
          .map(
            (cell, i) =>
              `<td style="border:1px solid #b9ddd5;padding:6px 8px;font-size:11px;color:#12343a;text-align:${
                numSet.has(i) ? 'center' : 'left'
              };font-weight:${numSet.has(i) ? '600' : '500'};">${esc(cell)}</td>`
          )
          .join('')}
      </tr>`
    )
    .join('');

  const totalHtml = input.totalRow
    ? `<tr style="background:#d8f3ec;">
        ${input.totalRow
          .map(
            (cell, i) =>
              `<td style="border:1px solid #0f5f57;padding:7px 8px;font-size:11.5px;color:#03312f;font-weight:800;text-align:${
                numSet.has(i) ? 'center' : 'left'
              };">${esc(cell)}</td>`
          )
          .join('')}
      </tr>`
    : '';

  const logoBlock = input.logoUrl
    ? `<img src="${esc(input.logoUrl)}" crossorigin="anonymous" style="width:52px;height:52px;object-fit:contain;border-radius:8px;" />`
    : '';

  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-99999px';
  container.style.top = '0';
  container.style.width = `${pageWidthPx}px`;
  container.style.padding = '30px 34px';
  container.style.background = '#ffffff';
  container.style.color = '#12343a';
  container.style.fontFamily = "'Hind Siliguri', 'Noto Sans Bengali', 'Inter', sans-serif";
  container.style.boxSizing = 'border-box';

  container.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:center;gap:14px;border-bottom:2.5px solid #075a54;padding-bottom:12px;margin-bottom:14px;">
      ${logoBlock}
      <div style="text-align:center;">
        <div style="font-size:21px;font-weight:800;color:#03312f;line-height:1.25;">${esc(input.instituteName)}</div>
        ${
          input.instituteAddress
            ? `<div style="font-size:11.5px;color:#4c726d;margin-top:2px;">${esc(input.instituteAddress)}</div>`
            : ''
        }
        <div style="font-size:14px;font-weight:700;color:#0f8f7f;margin-top:4px;">${esc(input.title)}</div>
        <div style="font-size:11px;color:#475569;margin-top:2px;">${esc(input.subtitle)}</div>
      </div>
    </div>
    <table style="width:100%;border-collapse:collapse;">
      <thead><tr>${thHtml}</tr></thead>
      <tbody>${bodyHtml}${totalHtml}</tbody>
    </table>
    <div style="display:flex;justify-content:space-between;margin-top:48px;padding:0 18px;font-size:11px;color:#334155;">
      <div style="text-align:center;border-top:1px solid #475569;padding-top:4px;min-width:155px;">
        ${isBn ? 'প্রস্তুতকারী / শ্রেণি শিক্ষক' : 'Prepared By / Class Teacher'}
      </div>
      <div style="text-align:center;border-top:1px solid #475569;padding-top:4px;min-width:155px;">
        ${isBn ? 'প্রধান শিক্ষক / অধ্যক্ষ' : 'Headmaster / Principal'}
      </div>
    </div>
    <div style="margin-top:12px;font-size:9.5px;color:#64748b;text-align:right;">
      ${isBn ? 'তৈরির সময়:' : 'Generated:'} ${esc(dateStr)}
    </div>
  `;

  document.body.appendChild(container);
  try {
    const canvas = await html2canvas(container, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
    });
    const pdf = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const imgW = pageW;
    const imgH = (canvas.height * imgW) / canvas.width;
    const imgData = canvas.toDataURL('image/png');

    let left = imgH;
    let pos = 0;
    pdf.addImage(imgData, 'PNG', 0, pos, imgW, imgH);
    left -= pageH;

    while (left > 2) {
      pos = left - imgH;
      pdf.addPage();
      pdf.addImage(imgData, 'PNG', 0, pos, imgW, imgH);
      left -= pageH;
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
