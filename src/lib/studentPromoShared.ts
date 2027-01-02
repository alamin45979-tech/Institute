import * as XLSX from 'xlsx';
import type { StudentPromotionBatch, StudentRecord } from '../types/portal';

export type StudentPromoScreenId =
  | 'stu-promo-merit'
  | 'stu-promo-without'
  | 'stu-promo-pushback';

export interface SharedPromoFilter {
  year: string;
  dept: string;
  comboKey: string;
}

function storageKey(instituteId: string): string {
  return `ip_stu_promo_filter_v1_${instituteId}`;
}

export function loadSharedPromoFilter(instituteId: string): SharedPromoFilter | null {
  try {
    const raw = window.localStorage.getItem(storageKey(instituteId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SharedPromoFilter>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      year: typeof parsed.year === 'string' ? parsed.year : '',
      dept: typeof parsed.dept === 'string' ? parsed.dept : '',
      comboKey: typeof parsed.comboKey === 'string' ? parsed.comboKey : '',
    };
  } catch {
    return null;
  }
}

export function saveSharedPromoFilter(
  instituteId: string,
  filter: SharedPromoFilter
): void {
  try {
    window.localStorage.setItem(storageKey(instituteId), JSON.stringify(filter));
  } catch {
    // Ignore storage quota errors
  }
}

export function syncSharedPromoFilterYear(instituteId: string, nextActiveYear: string): void {
  try {
    const raw = window.localStorage.getItem(storageKey(instituteId));
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<SharedPromoFilter>;
    window.localStorage.setItem(
      storageKey(instituteId),
      JSON.stringify({
        year: nextActiveYear,
        dept: typeof parsed?.dept === 'string' ? parsed.dept : '',
        comboKey: '',
      })
    );
  } catch {
    // Ignore storage errors
  }
}

export interface PromoRollValidationResult {
  invalidIds: Set<string>;
  duplicateInBatchIds: Set<string>;
  conflictWithTargetIds: Set<string>;
  rollRangeLabel: string;
  hasBlockingErrors: boolean;
}

export function computeRollValidation(
  chosen: StudentRecord[],
  rollMap: Record<string, string>,
  existingTargetRolls: Set<string>,
  duplicateRollBlocked: boolean
): PromoRollValidationResult {
  const invalidIds = new Set<string>();
  const duplicateInBatchIds = new Set<string>();
  const conflictWithTargetIds = new Set<string>();

  const seenRollToIds = new Map<string, string[]>();
  const validNumericRolls: number[] = [];

  for (const s of chosen) {
    const cleaned = (rollMap[s.id] ?? '').replace(/\D/g, '').trim();
    const num = Number(cleaned);
    if (!cleaned || Number.isNaN(num) || num <= 0) {
      invalidIds.add(s.id);
      continue;
    }
    validNumericRolls.push(num);
    const list = seenRollToIds.get(cleaned) || [];
    list.push(s.id);
    seenRollToIds.set(cleaned, list);

    if (duplicateRollBlocked && existingTargetRolls.has(cleaned)) {
      conflictWithTargetIds.add(s.id);
    }
  }

  if (duplicateRollBlocked) {
    for (const [, ids] of seenRollToIds.entries()) {
      if (ids.length > 1) {
        ids.forEach((id) => duplicateInBatchIds.add(id));
      }
    }
  }

  let rollRangeLabel = '-';
  if (validNumericRolls.length > 0) {
    validNumericRolls.sort((a, b) => a - b);
    const min = validNumericRolls[0];
    const max = validNumericRolls[validNumericRolls.length - 1];
    rollRangeLabel = min === max ? `${min}` : `${min}–${max}`;
  }

  return {
    invalidIds,
    duplicateInBatchIds,
    conflictWithTargetIds,
    rollRangeLabel,
    hasBlockingErrors:
      invalidIds.size > 0 ||
      duplicateInBatchIds.size > 0 ||
      conflictWithTargetIds.size > 0,
  };
}

export function formatPromoDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
  } catch {
    return iso;
  }
}

export interface PromotionNoticeRow {
  sl: number;
  studentCode: string;
  studentName: string;
  oldRoll: string;
  newRoll: string;
  group?: string;
  gpa?: string;
  letterGrade?: string;
  merit?: string;
  status?: string;
  targetClass?: string;
}

export function exportPromotionNoticeExcel(
  filename: string,
  title: string,
  subtitle: string,
  rows: PromotionNoticeRow[]
): void {
  const safeFile = filename.toLowerCase().endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  const sheetData: Array<Array<string | number>> = [
    [title],
    [subtitle],
    [],
    [
      'SL',
      'Student ID',
      'Student Name',
      'Old Roll',
      'New Roll',
      'Group',
      'GPA',
      'Grade',
      'Merit',
      'Status',
      'Target / Remark',
    ],
    ...rows.map((r) => [
      r.sl,
      r.studentCode || '-',
      r.studentName || '-',
      r.oldRoll || '-',
      r.newRoll || '-',
      r.group || '-',
      r.gpa || '-',
      r.letterGrade || '-',
      r.merit || '-',
      r.status || '-',
      r.targetClass || '-',
    ]),
  ];

  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 13 },
    { wch: 28 },
    { wch: 10 },
    { wch: 10 },
    { wch: 16 },
    { wch: 8 },
    { wch: 8 },
    { wch: 8 },
    { wch: 12 },
    { wch: 24 },
  ];
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 10 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 10 } },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Promotion List');
  XLSX.writeFile(wb, safeFile);
}

export function buildNoticeRowsFromBatch(batch: StudentPromotionBatch): PromotionNoticeRow[] {
  return batch.items.map((it, idx) => ({
    sl: idx + 1,
    studentCode: it.studentCode || '-',
    studentName: it.studentName || '-',
    oldRoll: it.prevRoll || '-',
    newRoll: it.newRoll || '-',
    group: batch.target.group || '-',
    gpa: it.gpa || '-',
    letterGrade: '-',
    merit: it.meritPosition ? String(it.meritPosition) : '-',
    status: batch.reverted ? 'Reverted' : 'Promoted',
    targetClass: `${batch.target.academicYear} · ${batch.target.className} (${batch.target.section})`,
  }));
}

export async function exportPromotionNoticePdf(
  filename: string,
  instituteName: string,
  title: string,
  subtitle: string,
  rows: PromotionNoticeRow[],
  options?: { isBangla?: boolean }
): Promise<void> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import('html2canvas-pro'),
    import('jspdf'),
  ]);

  const isBn = Boolean(options?.isBangla);
  const safeFile = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;

  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-99999px';
  container.style.top = '0';
  container.style.width = '794px';
  container.style.padding = '30px 32px';
  container.style.background = '#ffffff';
  container.style.color = '#12343a';
  container.style.fontFamily = "'Hind Siliguri', 'Noto Sans Bengali', 'Inter', sans-serif";
  container.style.boxSizing = 'border-box';

  const headerEsc = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const thStyle =
    'border:1px solid #0f5f57;padding:6px 6px;font-size:11px;font-weight:700;text-align:center;color:#ffffff;background:#075a54;';
  const tdBase =
    'border:1px solid #b9ddd5;padding:5px 6px;font-size:11px;color:#12343a;';

  const rowsHtml = rows
    .map(
      (r, idx) => `
      <tr style="background:${idx % 2 === 1 ? '#f2faf8' : '#ffffff'};">
        <td style="${tdBase}text-align:center;">${r.sl}</td>
        <td style="${tdBase}text-align:center;font-family:monospace;">${headerEsc(r.studentCode || '-')}</td>
        <td style="${tdBase}text-align:left;font-weight:600;">${headerEsc(r.studentName || '-')}</td>
        <td style="${tdBase}text-align:center;">${headerEsc(r.oldRoll || '-')}</td>
        <td style="${tdBase}text-align:center;font-weight:700;color:#075a54;">${headerEsc(r.newRoll || '-')}</td>
        <td style="${tdBase}text-align:center;">${headerEsc(r.group || '-')}</td>
        <td style="${tdBase}text-align:center;">${headerEsc(r.gpa || '-')}</td>
        <td style="${tdBase}text-align:center;font-weight:700;">${headerEsc(r.letterGrade || '-')}</td>
        <td style="${tdBase}text-align:center;">${headerEsc(r.merit || '-')}</td>
        <td style="${tdBase}text-align:center;">${headerEsc(r.status || '-')}</td>
      </tr>`
    )
    .join('');

  container.innerHTML = `
    <div style="border-bottom:2px solid #075a54;padding-bottom:10px;margin-bottom:12px;text-align:center;">
      <div style="font-size:20px;font-weight:800;color:#03312f;">${headerEsc(instituteName)}</div>
      <div style="font-size:14px;font-weight:700;color:#0f8f7f;margin-top:2px;">${headerEsc(title)}</div>
      <div style="font-size:11.5px;color:#4c726d;margin-top:2px;">${headerEsc(subtitle)}</div>
    </div>
    <table style="width:100%;border-collapse:collapse;">
      <thead>
        <tr>
          <th style="${thStyle}width:34px;">${isBn ? 'ক্রম' : 'SL'}</th>
          <th style="${thStyle}width:72px;">${isBn ? 'আইডি' : 'ID'}</th>
          <th style="${thStyle}text-align:left;">${isBn ? 'শিক্ষার্থীর নাম' : 'Student Name'}</th>
          <th style="${thStyle}width:56px;">${isBn ? 'পুরনো রোল' : 'Old Roll'}</th>
          <th style="${thStyle}width:56px;">${isBn ? 'নতুন রোল' : 'New Roll'}</th>
          <th style="${thStyle}width:84px;">${isBn ? 'বিভাগ' : 'Group'}</th>
          <th style="${thStyle}width:44px;">GPA</th>
          <th style="${thStyle}width:46px;">${isBn ? 'গ্রেড' : 'Grade'}</th>
          <th style="${thStyle}width:44px;">${isBn ? 'মেধা' : 'Merit'}</th>
          <th style="${thStyle}width:72px;">${isBn ? 'অবস্থা' : 'Status'}</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div style="display:flex;justify-content:space-between;margin-top:46px;padding:0 16px;font-size:11px;color:#334155;">
      <div style="text-align:center;border-top:1px solid #475569;padding-top:4px;min-width:150px;">
        ${isBn ? 'শ্রেণি শিক্ষকের স্বাক্ষর' : 'Class Teacher Signature'}
      </div>
      <div style="text-align:center;border-top:1px solid #475569;padding-top:4px;min-width:150px;">
        ${isBn ? 'প্রধান শিক্ষক / অধ্যক্ষ' : 'Headmaster / Principal'}
      </div>
    </div>
    <div style="margin-top:14px;font-size:9.5px;color:#64748b;text-align:right;">
      ${isBn ? 'প্রকাশের তারিখ:' : 'Generated:'} ${headerEsc(formatPromoDateTime(new Date().toISOString()))}
    </div>
  `;

  document.body.appendChild(container);
  try {
    const canvas = await html2canvas(container, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
    });
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const imgWidth = pageWidth;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;

    const imgData = canvas.toDataURL('image/png');
    let heightLeft = imgHeight;
    let position = 0;

    pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
    heightLeft -= pageHeight;

    while (heightLeft > 2) {
      position = heightLeft - imgHeight;
      pdf.addPage();
      pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
      heightLeft -= pageHeight;
    }

    pdf.save(safeFile);
  } finally {
    document.body.removeChild(container);
  }
}

export function cleanFileSegment(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9\u0980-\u09ff]+/g, '_')
    .replace(/^_+|_+$/g, '');
}
