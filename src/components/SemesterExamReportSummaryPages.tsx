import React, { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  getExamResult,
  loadMarkSheetsForSubjects,
  makeResultId,
} from '../services/examService';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  ExamResultDoc,
  ExamSetupPayload,
  ExamTermRecord,
  Institute,
  StudentRecord,
  SubjectItem,
  SubjectsPayload,
} from '../types/portal';
import {
  FloatingSectionCard,
  TealEmptyBox,
  TealMultiChipSelect,
  TealPagination,
  TealSelect,
  TealToast,
  getClassSortRank,
  stripDuplicateYearSuffix,
  type TealSelectOption,
} from './TealFormPrimitives';

export interface SemReportSummaryPageProps {
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig: ClassMappingsPayload | null;
  subjectsConfig: SubjectsPayload;
  examSetup: ExamSetupPayload;
  students: StudentRecord[];
}

interface SectionCombo {
  value: string;
  label: string;
  className: string;
  shift: string;
  section: string;
  groups: string[];
}

const SEP = '||';
const GRADES = ['A+', 'A', 'A-', 'B', 'C', 'D', 'F'] as const;

/* =====================================================================
 * Shared helpers
 * ===================================================================== */

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildYearOptions(masterConfig: AcademicMasterPayload): TealSelectOption[] {
  const years = new Set<string>();
  if (masterConfig.activeYear) years.add(masterConfig.activeYear);
  for (const y of masterConfig.academicYears || []) {
    if (y.trim()) years.add(y.trim());
  }
  return Array.from(years)
    .sort((a, b) => b.localeCompare(a))
    .map((y) => ({ value: y, label: y }));
}

function buildDeptOptions(
  masterConfig: AcademicMasterPayload,
  mappingsConfig: ClassMappingsPayload | null
): TealSelectOption[] {
  const depts = new Set<string>();
  for (const d of masterConfig.departments || []) {
    if (d.trim()) depts.add(d.trim());
  }
  for (const r of mappingsConfig?.rows || []) {
    if (r.active && r.department?.trim()) depts.add(r.department.trim());
  }
  if (depts.size === 0) depts.add('School');
  return Array.from(depts).map((d) => ({ value: d, label: d }));
}

function buildSectionCombos(
  mappingsConfig: ClassMappingsPayload | null,
  students: StudentRecord[],
  department: string,
  academicYear?: string
): SectionCombo[] {
  const map = new Map<string, SectionCombo>();
  const activeRows = (mappingsConfig?.rows || []).filter(
    (r) =>
      r.active &&
      (!department || r.department === department) &&
      (!academicYear || !r.academicYear || r.academicYear === academicYear)
  );

  for (const r of activeRows) {
    const className = r.className?.trim();
    const shift = r.shift?.trim() || 'Day';
    const sections = Array.isArray(r.sections) && r.sections.length > 0 ? r.sections : ['A'];
    const rowGroups = Array.isArray(r.groups) ? r.groups.filter((g) => g?.trim()) : [];
    if (!className) continue;
    for (const sec of sections) {
      const section = sec?.trim() || 'A';
      const key = `${className}${SEP}${shift}${SEP}${section}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          value: key,
          label: `${className} - ${shift} - ${section}`,
          className,
          shift,
          section,
          groups: rowGroups.length > 0 ? [...new Set(rowGroups)] : [],
        });
      } else if (rowGroups.length > 0) {
        const merged = new Set([...existing.groups, ...rowGroups]);
        existing.groups = Array.from(merged);
      }
    }
  }

  // Fallback to active student records if no mapping rows matched
  if (map.size === 0) {
    for (const st of students) {
      if (st.status !== 'active') continue;
      if (academicYear && st.academicYear && st.academicYear !== academicYear) continue;
      if (department && st.department && st.department !== department) continue;
      const className = st.className?.trim();
      if (!className) continue;
      const shift = st.shift?.trim() || 'Day';
      const section = st.section?.trim() || 'A';
      const group = st.group?.trim();
      const key = `${className}${SEP}${shift}${SEP}${section}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          value: key,
          label: `${className} - ${shift} - ${section}`,
          className,
          shift,
          section,
          groups: group ? [group] : [],
        });
      } else if (group && !existing.groups.includes(group)) {
        existing.groups.push(group);
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const ra = getClassSortRank(a.className);
    const rb = getClassSortRank(b.className);
    if (ra !== rb) return ra - rb;
    const cCmp = a.className.localeCompare(b.className);
    if (cCmp !== 0) return cCmp;
    const shCmp = a.shift.localeCompare(b.shift);
    if (shCmp !== 0) return shCmp;
    return a.section.localeCompare(b.section);
  });
}

function buildSemesterExams(
  exams: ExamTermRecord[],
  academicYear: string,
  department: string
): ExamTermRecord[] {
  const nonCt = (exams || []).filter((e) => e.examType !== 'Class Test');
  const exact = nonCt.filter(
    (e) =>
      (!academicYear || !e.academicYear || e.academicYear === academicYear) &&
      (!department || !e.department || e.department === department)
  );
  const pool = exact.length > 0 ? exact : nonCt;
  return [...pool].sort((a, b) => (a.serial ?? 9999) - (b.serial ?? 9999));
}

function formatExamLabel(title: string): string {
  return stripDuplicateYearSuffix(title || '').trim() || title;
}

function resolveSubjectsForClass(
  subjectsConfig: SubjectsPayload,
  academicYear: string,
  department: string,
  className: string
): SubjectItem[] {
  const itemsById = new Map<string, SubjectItem>();
  for (const item of subjectsConfig.items || []) {
    itemsById.set(item.id, item);
  }

  const allConfigs = subjectsConfig.configurations || [];
  let matched = allConfigs.filter(
    (c) =>
      c.active &&
      c.className === className &&
      (!academicYear || !c.academicYear || c.academicYear === academicYear) &&
      (!department || !c.department || c.department === department)
  );

  if (matched.length === 0) {
    matched = allConfigs.filter(
      (c) => c.active && c.className === className && (!department || !c.department || c.department === department)
    );
  }

  if (matched.length > 0) {
    return [...matched]
      .sort((a, b) => (a.serial ?? 9999) - (b.serial ?? 9999))
      .map((cfg) => {
        const base = itemsById.get(cfg.subjectId);
        return {
          id: cfg.subjectId,
          code: cfg.subjectCode || base?.code || '',
          name: cfg.subjectName || base?.name || cfg.subjectCode || 'Subject',
          shortName: base?.shortName,
          department: cfg.department || base?.department || department,
          subjectType: cfg.subjectType || base?.subjectType || 'Compulsory',
          fullMarks: cfg.fullMarks || base?.fullMarks || 100,
          passMarks: cfg.passMarks || base?.passMarks || 33,
          active: true,
        };
      });
  }

  return (subjectsConfig.items || []).filter(
    (it) => it.active && (!department || !it.department || it.department === department)
  );
}

function buildGroupsForSection(
  combo: SectionCombo | undefined,
  students: StudentRecord[],
  academicYear: string,
  department: string
): TealSelectOption[] {
  if (!combo) return [];
  const groups = new Set<string>();
  for (const g of combo.groups) {
    if (g?.trim()) groups.add(g.trim());
  }
  for (const st of students) {
    if (st.status !== 'active') continue;
    if (academicYear && st.academicYear && st.academicYear !== academicYear) continue;
    if (department && st.department && st.department !== department) continue;
    if (
      st.className === combo.className &&
      (st.shift || 'Day') === combo.shift &&
      (st.section || 'A') === combo.section &&
      st.group?.trim()
    ) {
      groups.add(st.group.trim());
    }
  }
  if (groups.size === 0) groups.add('General');
  return Array.from(groups).map((g) => ({ value: g, label: g }));
}

function sortStudentsByRoll(list: StudentRecord[]): StudentRecord[] {
  return [...list].sort((a, b) => {
    const ra = Number(a.roll);
    const rb = Number(b.roll);
    const aNum = Number.isFinite(ra) && ra > 0;
    const bNum = Number.isFinite(rb) && rb > 0;
    if (aNum && bNum && ra !== rb) return ra - rb;
    return String(a.roll || a.studentCode || '').localeCompare(String(b.roll || b.studentCode || ''));
  });
}

function safeFileSlug(raw: string): string {
  return (raw || 'report')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

async function exportPagesToPdf(
  pageHtmlList: string[],
  filename: string,
  orientation: 'portrait' | 'landscape' = 'portrait'
): Promise<void> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import('html2canvas-pro'),
    import('jspdf'),
  ]);

  const widthPx = orientation === 'landscape' ? 1122 : 794;
  const pdf = new jsPDF({
    orientation,
    unit: 'pt',
    format: 'a4',
  });
  const pdfW = pdf.internal.pageSize.getWidth();
  const pdfH = pdf.internal.pageSize.getHeight();
  const margin = 20;
  const usableW = pdfW - margin * 2;
  const usableH = pdfH - margin * 2;

  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-99999px';
  host.style.top = '0';
  host.style.width = `${widthPx}px`;
  host.style.background = '#ffffff';
  host.style.zIndex = '-1';
  host.style.fontFamily = "'Anek Bangla', 'Noto Sans Bengali', 'Inter', sans-serif";
  document.body.appendChild(host);

  try {
    if (document.fonts && 'ready' in document.fonts) {
      await document.fonts.ready;
    }

    let wroteAnyPage = false;

    for (let i = 0; i < pageHtmlList.length; i += 1) {
      host.innerHTML = pageHtmlList[i];
      await new Promise((r) => setTimeout(r, 40));
      const canvas = await html2canvas(host, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });

      const imgW = usableW;
      const imgH = (canvas.height * imgW) / canvas.width;

      if (imgH <= usableH) {
        if (wroteAnyPage) pdf.addPage();
        pdf.addImage(canvas.toDataURL('image/png'), 'PNG', margin, margin, imgW, imgH);
        wroteAnyPage = true;
      } else {
        const pxPerPt = canvas.width / usableW;
        const pageSlicePx = Math.floor(usableH * pxPerPt);
        let offsetY = 0;
        while (offsetY < canvas.height) {
          const sliceH = Math.min(pageSlicePx, canvas.height - offsetY);
          const sliceCanvas = document.createElement('canvas');
          sliceCanvas.width = canvas.width;
          sliceCanvas.height = sliceH;
          const ctx = sliceCanvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
            ctx.drawImage(canvas, 0, offsetY, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
          }
          if (wroteAnyPage) pdf.addPage();
          const renderH = (sliceH * usableW) / sliceCanvas.width;
          pdf.addImage(sliceCanvas.toDataURL('image/png'), 'PNG', margin, margin, usableW, renderH);
          wroteAnyPage = true;
          offsetY += sliceH;
        }
      }
    }

    pdf.save(filename);
  } finally {
    host.remove();
  }
}

/* =====================================================================
 * Exact SVG icons from uploaded HTML snapshots
 * ===================================================================== */

const SearchGlassIcon: React.FC = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" className="shrink-0">
    <circle
      cx="11"
      cy="11"
      r="7"
      stroke="#ffffff"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M20 20L16 16"
      stroke="#ffffff"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const DownloadTrayIcon: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" className="shrink-0">
    <path
      d="M12 3.5V15M12 15L7.5 10.5M12 15L16.5 10.5"
      stroke="#ffffff"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M4 14.5V17C4 18.6569 5.34315 20 7 20H17C18.6569 20 20 18.6569 20 17V14.5"
      stroke="#ffffff"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const PdfFileIcon: React.FC = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" className="shrink-0">
    <path
      d="M14 2H6C4.89543 2 4 2.89543 4 4V20C4 21.1046 4.89543 22 6 22H18C19.1046 22 20 21.1046 20 20V8L14 2Z"
      stroke="#ffffff"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M14 2V8H20" stroke="#ffffff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8 14H16M8 18H13" stroke="#ffffff" strokeWidth="1.9" strokeLinecap="round" />
  </svg>
);

const ExcelFileIcon: React.FC = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" className="shrink-0">
    <path
      d="M14 2H6C4.89543 2 4 2.89543 4 4V20C4 21.1046 4.89543 22 6 22H18C19.1046 22 20 21.1046 20 20V8L14 2Z"
      stroke="#ffffff"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M14 2V8H20" stroke="#ffffff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8 13H16M8 17H16M12 10V20" stroke="#ffffff" strokeWidth="1.9" strokeLinecap="round" />
  </svg>
);

/* =====================================================================
 * 1. Blank mark entry sheet (sem-rep-blank-markinput)
 * ===================================================================== */

export const SemBlankMarkSheetPage: React.FC<SemReportSummaryPageProps> = ({
  institute,
  masterConfig,
  mappingsConfig,
  subjectsConfig,
  examSetup,
  students,
}) => {
  const yearOptions = useMemo(() => buildYearOptions(masterConfig), [masterConfig]);
  const deptOptions = useMemo(
    () => buildDeptOptions(masterConfig, mappingsConfig),
    [masterConfig, mappingsConfig]
  );

  const [academicYear, setAcademicYear] = useState(
    masterConfig.activeYear || yearOptions[0]?.value || ''
  );
  const [department, setDepartment] = useState('');
  const [sectionKey, setSectionKey] = useState('');
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [examId, setExamId] = useState('');
  const [generatingLayout, setGeneratingLayout] = useState<1 | 2 | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const sectionCombos = useMemo(
    () => buildSectionCombos(mappingsConfig, students, department, academicYear),
    [mappingsConfig, students, department, academicYear]
  );

  const sectionOptions = useMemo<TealSelectOption[]>(
    () => sectionCombos.map((c) => ({ value: c.value, label: c.label })),
    [sectionCombos]
  );

  const activeCombo = useMemo(
    () => sectionCombos.find((c) => c.value === sectionKey),
    [sectionCombos, sectionKey]
  );

  const groupOptions = useMemo(
    () => buildGroupsForSection(activeCombo, students, academicYear, department),
    [activeCombo, students, academicYear, department]
  );

  const examList = useMemo(
    () => buildSemesterExams(examSetup.exams || [], academicYear, department),
    [examSetup.exams, academicYear, department]
  );

  const examOptions = useMemo<TealSelectOption[]>(
    () => examList.map((e) => ({ value: e.id, label: formatExamLabel(e.title) })),
    [examList]
  );

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast((prev) => (prev?.message === message ? null : prev)), 3500);
  };

  const handleDownloadLayout = async (layout: 1 | 2) => {
    if (!academicYear || !department || !activeCombo || selectedGroups.length === 0 || !examId) {
      showToast('error', 'Please fill in all required fields first.');
      return;
    }

    const exam = examList.find((e) => e.id === examId);
    const examTitle = exam ? formatExamLabel(exam.title) : 'Semester Exam';

    const matchedStudents = sortStudentsByRoll(
      students.filter((st) => {
        if (st.status !== 'active') return false;
        if (academicYear && st.academicYear && st.academicYear !== academicYear) return false;
        if (department && st.department && st.department !== department) return false;
        if (st.className !== activeCombo.className) return false;
        if ((st.shift || 'Day') !== activeCombo.shift) return false;
        if ((st.section || 'A') !== activeCombo.section) return false;
        const stGroup = st.group?.trim() || 'General';
        return selectedGroups.includes(stGroup);
      })
    );

    if (matchedStudents.length === 0) {
      showToast('error', 'No active students found for the selected criteria.');
      return;
    }

    const subjects = resolveSubjectsForClass(
      subjectsConfig,
      academicYear,
      department,
      activeCombo.className
    );

    if (layout === 2 && subjects.length === 0) {
      showToast('error', 'No active subjects configured for this class.');
      return;
    }

    const groupText = selectedGroups.join(', ');
    const instName = escapeHtml(institute.name);
    const instAddr = escapeHtml(institute.address || '');
    const instMeta = [
      institute.code ? `Code: ${escapeHtml(institute.code)}` : '',
      institute.phone ? `Phone: ${escapeHtml(institute.phone)}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    setGeneratingLayout(layout);
    try {
      let pages: string[] = [];

      if (layout === 1) {
        const rowsHtml = matchedStudents
          .map(
            (st, idx) => `
              <tr style="background:${idx % 2 === 1 ? '#f4fbf9' : '#ffffff'};">
                <td style="border:1px solid #8bbfb5;padding:6px 5px;text-align:center;font-size:11px;">${escapeHtml(st.roll || idx + 1)}</td>
                <td style="border:1px solid #8bbfb5;padding:6px 6px;text-align:center;font-size:11px;">${escapeHtml(st.studentCode || st.id)}</td>
                <td style="border:1px solid #8bbfb5;padding:6px 8px;text-align:left;font-size:11px;font-weight:500;">${escapeHtml(st.name)}</td>
                <td style="border:1px solid #8bbfb5;padding:6px 4px;"></td>
                <td style="border:1px solid #8bbfb5;padding:6px 4px;"></td>
                <td style="border:1px solid #8bbfb5;padding:6px 4px;"></td>
                <td style="border:1px solid #8bbfb5;padding:6px 4px;"></td>
                <td style="border:1px solid #8bbfb5;padding:6px 4px;"></td>
              </tr>`
          )
          .join('');

        pages = [
          `<div style="padding:20px 24px;color:#0f2b30;background:#ffffff;box-sizing:border-box;">
            <div style="text-align:center;border-bottom:2px solid #075a54;padding-bottom:10px;margin-bottom:12px;">
              <div style="font-size:20px;font-weight:700;color:#03312f;">${instName}</div>
              ${instAddr ? `<div style="font-size:11.5px;color:#334e54;margin-top:2px;">${instAddr}</div>` : ''}
              ${instMeta ? `<div style="font-size:10.5px;color:#4f6b70;margin-top:1px;">${instMeta}</div>` : ''}
              <div style="display:inline-block;margin-top:8px;padding:4px 14px;border-radius:6px;background:#075a54;color:#ffffff;font-size:12px;font-weight:700;letter-spacing:0.4px;">
                Blank Mark Entry Sheet (Layout 1)
              </div>
            </div>
            <table style="width:100%;border-collapse:collapse;margin-bottom:12px;font-size:11.5px;">
              <tr>
                <td style="padding:3px 4px;"><strong>Exam:</strong> ${escapeHtml(examTitle)}</td>
                <td style="padding:3px 4px;"><strong>Academic Year:</strong> ${escapeHtml(academicYear)}</td>
                <td style="padding:3px 4px;"><strong>Department:</strong> ${escapeHtml(department)}</td>
              </tr>
              <tr>
                <td style="padding:3px 4px;"><strong>Class-Shift-Section:</strong> ${escapeHtml(activeCombo.label)}</td>
                <td style="padding:3px 4px;"><strong>Group:</strong> ${escapeHtml(groupText)}</td>
                <td style="padding:3px 4px;"><strong>Subject:</strong> ______________________</td>
              </tr>
            </table>
            <table style="width:100%;border-collapse:collapse;">
              <thead>
                <tr style="background:#075a54;color:#ffffff;">
                  <th style="border:1px solid #075a54;padding:7px 5px;font-size:11px;width:48px;">Roll</th>
                  <th style="border:1px solid #075a54;padding:7px 6px;font-size:11px;width:100px;">Student ID</th>
                  <th style="border:1px solid #075a54;padding:7px 8px;font-size:11px;text-align:left;">Student Name</th>
                  <th style="border:1px solid #075a54;padding:7px 4px;font-size:11px;width:58px;">WR</th>
                  <th style="border:1px solid #075a54;padding:7px 4px;font-size:11px;width:58px;">MCQ</th>
                  <th style="border:1px solid #075a54;padding:7px 4px;font-size:11px;width:58px;">PR</th>
                  <th style="border:1px solid #075a54;padding:7px 4px;font-size:11px;width:62px;">Total</th>
                  <th style="border:1px solid #075a54;padding:7px 4px;font-size:11px;width:90px;">Remark</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
            <div style="display:flex;justify-content:space-between;margin-top:46px;padding:0 16px;font-size:11.5px;font-weight:600;color:#0f2b30;">
              <div style="border-top:1px solid #0f2b30;padding-top:5px;min-width:150px;text-align:center;">Examiner Signature</div>
              <div style="border-top:1px solid #0f2b30;padding-top:5px;min-width:150px;text-align:center;">Head of Institute</div>
            </div>
          </div>`,
        ];
      } else {
        pages = subjects.map((sub) => {
          const rowsHtml = matchedStudents
            .map(
              (st, idx) => `
                <tr style="background:${idx % 2 === 1 ? '#f4fbf9' : '#ffffff'};">
                  <td style="border:1px solid #8bbfb5;padding:6px 5px;text-align:center;font-size:11px;">${escapeHtml(st.roll || idx + 1)}</td>
                  <td style="border:1px solid #8bbfb5;padding:6px 6px;text-align:center;font-size:11px;">${escapeHtml(st.studentCode || st.id)}</td>
                  <td style="border:1px solid #8bbfb5;padding:6px 8px;text-align:left;font-size:11px;font-weight:500;">${escapeHtml(st.name)}</td>
                  <td style="border:1px solid #8bbfb5;padding:6px 4px;"></td>
                  <td style="border:1px solid #8bbfb5;padding:6px 4px;"></td>
                  <td style="border:1px solid #8bbfb5;padding:6px 4px;"></td>
                  <td style="border:1px solid #8bbfb5;padding:6px 4px;"></td>
                  <td style="border:1px solid #8bbfb5;padding:6px 4px;"></td>
                  <td style="border:1px solid #8bbfb5;padding:6px 4px;"></td>
                </tr>`
            )
            .join('');

          return `<div style="padding:20px 24px;color:#0f2b30;background:#ffffff;box-sizing:border-box;">
            <div style="text-align:center;border-bottom:2px solid #075a54;padding-bottom:10px;margin-bottom:12px;">
              <div style="font-size:20px;font-weight:700;color:#03312f;">${instName}</div>
              ${instAddr ? `<div style="font-size:11.5px;color:#334e54;margin-top:2px;">${instAddr}</div>` : ''}
              ${instMeta ? `<div style="font-size:10.5px;color:#4f6b70;margin-top:1px;">${instMeta}</div>` : ''}
              <div style="display:inline-block;margin-top:8px;padding:4px 14px;border-radius:6px;background:#075a54;color:#ffffff;font-size:12px;font-weight:700;letter-spacing:0.4px;">
                Blank Mark Entry Sheet (Layout 2)
              </div>
            </div>
            <table style="width:100%;border-collapse:collapse;margin-bottom:12px;font-size:11.5px;">
              <tr>
                <td style="padding:3px 4px;"><strong>Exam:</strong> ${escapeHtml(examTitle)}</td>
                <td style="padding:3px 4px;"><strong>Academic Year:</strong> ${escapeHtml(academicYear)}</td>
                <td style="padding:3px 4px;"><strong>Department:</strong> ${escapeHtml(department)}</td>
              </tr>
              <tr>
                <td style="padding:3px 4px;"><strong>Class-Shift-Section:</strong> ${escapeHtml(activeCombo.label)}</td>
                <td style="padding:3px 4px;"><strong>Group:</strong> ${escapeHtml(groupText)}</td>
                <td style="padding:3px 4px;"><strong>Total Students:</strong> ${matchedStudents.length}</td>
              </tr>
              <tr>
                <td colspan="2" style="padding:3px 4px;"><strong>Subject:</strong> ${escapeHtml(sub.code ? `${sub.code} - ${sub.name}` : sub.name)}</td>
                <td style="padding:3px 4px;"><strong>Full / Pass Marks:</strong> ${sub.fullMarks} / ${sub.passMarks}</td>
              </tr>
            </table>
            <table style="width:100%;border-collapse:collapse;">
              <thead>
                <tr style="background:#075a54;color:#ffffff;">
                  <th style="border:1px solid #075a54;padding:7px 5px;font-size:11px;width:44px;">Roll</th>
                  <th style="border:1px solid #075a54;padding:7px 6px;font-size:11px;width:92px;">Student ID</th>
                  <th style="border:1px solid #075a54;padding:7px 8px;font-size:11px;text-align:left;">Student Name</th>
                  <th style="border:1px solid #075a54;padding:7px 4px;font-size:11px;width:50px;">WR</th>
                  <th style="border:1px solid #075a54;padding:7px 4px;font-size:11px;width:50px;">MCQ</th>
                  <th style="border:1px solid #075a54;padding:7px 4px;font-size:11px;width:50px;">PR</th>
                  <th style="border:1px solid #075a54;padding:7px 4px;font-size:11px;width:54px;">Total</th>
                  <th style="border:1px solid #075a54;padding:7px 4px;font-size:11px;width:48px;">Absent</th>
                  <th style="border:1px solid #075a54;padding:7px 4px;font-size:11px;width:78px;">Remark</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
            <div style="display:flex;justify-content:space-between;margin-top:44px;padding:0 16px;font-size:11.5px;font-weight:600;color:#0f2b30;">
              <div style="border-top:1px solid #0f2b30;padding-top:5px;min-width:150px;text-align:center;">Examiner Signature</div>
              <div style="border-top:1px solid #0f2b30;padding-top:5px;min-width:150px;text-align:center;">Head of Institute</div>
            </div>
          </div>`;
        });
      }

      const filename = `blank_mark_sheet_layout${layout}_${safeFileSlug(activeCombo.label)}_${safeFileSlug(academicYear)}.pdf`;
      await exportPagesToPdf(pages, filename, 'portrait');
      showToast('success', `Layout ${layout} PDF downloaded successfully.`);
    } catch (err) {
      console.error(err);
      showToast('error', 'Failed to generate PDF. Please try again.');
    } finally {
      setGeneratingLayout(null);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast
        feedback={toast ? { type: toast.type, text: toast.message } : null}
        onClose={() => setToast(null)}
      />

      <FloatingSectionCard badge="Blank mark entry sheet">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px] gap-y-[14px]">
          <TealSelect
            label="Academic Year"
            required
            placeholder="Select academic year"
            options={yearOptions}
            value={academicYear}
            onChange={(val) => {
              setAcademicYear(val);
              setSectionKey('');
              setSelectedGroups([]);
              setExamId('');
            }}
            clearable
          />

          <TealSelect
            label="Department"
            required
            placeholder="Select department"
            options={deptOptions}
            value={department}
            onChange={(val) => {
              setDepartment(val);
              setSectionKey('');
              setSelectedGroups([]);
              setExamId('');
            }}
            clearable
          />

          <TealSelect
            label="Class-Shift-Section"
            required
            placeholder="Select class-shift-section"
            options={sectionOptions}
            value={sectionKey}
            onChange={(val) => {
              setSectionKey(val);
              setSelectedGroups([]);
            }}
            clearable
          />

          <div className={!activeCombo ? 'opacity-65 pointer-events-none' : ''}>
            <TealMultiChipSelect
              label="Group"
              required
              placeholder="Select group"
              options={groupOptions}
              values={selectedGroups}
              onChange={setSelectedGroups}
            />
          </div>

          <TealSelect
            label="Semester exams"
            required
            placeholder="Select exam"
            options={examOptions}
            value={examId}
            onChange={setExamId}
            clearable
          />
        </div>
      </FloatingSectionCard>

      <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] mt-[8px]">
        <div className="flex flex-wrap justify-end gap-[12px]">
          <button
            type="button"
            disabled={generatingLayout !== null}
            onClick={() => handleDownloadLayout(1)}
            className="min-h-[43px] px-5 rounded-[8px] flex items-center justify-center gap-2 text-white text-[14px] font-semibold cursor-pointer transition-opacity hover:opacity-95 disabled:opacity-60 disabled:cursor-not-allowed"
            style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
          >
            {generatingLayout === 1 ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <DownloadTrayIcon />
            )}
            <span>Layout 1</span>
          </button>

          <button
            type="button"
            disabled={generatingLayout !== null}
            onClick={() => handleDownloadLayout(2)}
            className="min-h-[43px] px-5 rounded-[8px] flex items-center justify-center gap-2 text-white text-[14px] font-semibold cursor-pointer transition-opacity hover:opacity-95 disabled:opacity-60 disabled:cursor-not-allowed"
            style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
          >
            {generatingLayout === 2 ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <DownloadTrayIcon />
            )}
            <span>Layout 2</span>
          </button>
        </div>
      </div>
    </div>
  );
};

/* =====================================================================
 * 2. Unassigned Marks / Mark entry status (sem-rep-unassigned)
 * ===================================================================== */

interface UnassignedRow {
  sectionKey: string;
  sectionLabel: string;
  totalSubjects: number;
  withMarks: string[];
  withoutMarks: string[];
}

export const SemUnassignedMarksPage: React.FC<SemReportSummaryPageProps> = ({
  institute,
  masterConfig,
  mappingsConfig,
  subjectsConfig,
  examSetup,
  students,
}) => {
  const yearOptions = useMemo(() => buildYearOptions(masterConfig), [masterConfig]);
  const deptOptions = useMemo(
    () => buildDeptOptions(masterConfig, mappingsConfig),
    [masterConfig, mappingsConfig]
  );

  const [academicYear, setAcademicYear] = useState(
    masterConfig.activeYear || yearOptions[0]?.value || ''
  );
  const [department, setDepartment] = useState('');
  const [examId, setExamId] = useState('');

  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState<'pdf' | 'excel' | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [rows, setRows] = useState<UnassignedRow[]>([]);
  const [appliedExamTitle, setAppliedExamTitle] = useState('');
  const [appliedYear, setAppliedYear] = useState('');
  const [appliedDept, setAppliedDept] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [rowsPerPage, setRowsPerPage] = useState(50);
  const [currentPage, setCurrentPage] = useState(1);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const examList = useMemo(
    () => buildSemesterExams(examSetup.exams || [], academicYear, department),
    [examSetup.exams, academicYear, department]
  );

  const examOptions = useMemo<TealSelectOption[]>(
    () => examList.map((e) => ({ value: e.id, label: formatExamLabel(e.title) })),
    [examList]
  );

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast((prev) => (prev?.message === message ? null : prev)), 3500);
  };

  const handleSearch = async () => {
    if (!academicYear || !department || !examId) {
      showToast('error', 'Please select academic year, department and exam.');
      return;
    }

    setLoading(true);
    setHasSearched(true);
    setCurrentPage(1);
    const exam = examList.find((e) => e.id === examId);
    setAppliedExamTitle(exam ? formatExamLabel(exam.title) : 'Semester Exam');
    setAppliedYear(academicYear);
    setAppliedDept(department);

    try {
      const combos = buildSectionCombos(mappingsConfig, students, department, academicYear);
      const result: UnassignedRow[] = await Promise.all(
        combos.map(async (combo) => {
          const subjects = resolveSubjectsForClass(
            subjectsConfig,
            academicYear,
            department,
            combo.className
          );
          if (subjects.length === 0) {
            return {
              sectionKey: combo.value,
              sectionLabel: combo.label,
              totalSubjects: 0,
              withMarks: [],
              withoutMarks: [],
            };
          }

          const sheets = await loadMarkSheetsForSubjects(
            institute.id,
            examId,
            combo.className,
            combo.shift,
            combo.section,
            subjects
          );
          const withMarksIds = new Set<string>();
          for (const sh of sheets) {
            if (sh.entries && Object.keys(sh.entries).length > 0) {
              withMarksIds.add(sh.subjectId);
            }
          }

          const withMarks: string[] = [];
          const withoutMarks: string[] = [];
          for (const sub of subjects) {
            const label = sub.name || sub.code || 'Subject';
            if (withMarksIds.has(sub.id)) withMarks.push(label);
            else withoutMarks.push(label);
          }

          return {
            sectionKey: combo.value,
            sectionLabel: combo.label,
            totalSubjects: subjects.length,
            withMarks,
            withoutMarks,
          };
        })
      );

      setRows(result);
    } catch (err) {
      console.error(err);
      showToast('error', 'Failed to load mark entry status.');
    } finally {
      setLoading(false);
    }
  };

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.sectionLabel.toLowerCase().includes(q) ||
        r.withMarks.some((s) => s.toLowerCase().includes(q)) ||
        r.withoutMarks.some((s) => s.toLowerCase().includes(q))
    );
  }, [rows, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const pageRows = filteredRows.slice((safePage - 1) * rowsPerPage, safePage * rowsPerPage);

  const handleDownloadExcel = async () => {
    if (filteredRows.length === 0) return;
    setExporting('excel');
    try {
      const XLSX = await import('xlsx');
      const data = filteredRows.map((r) => ({
        Section: r.sectionLabel,
        'Total Subjects': r.totalSubjects,
        'Subjects With Marks': r.withMarks.join(', '),
        'Subjects With Marks (Count)': r.withMarks.length,
        'Subjects Without Marks': r.withoutMarks.join(', '),
        'Subjects Without Marks (Count)': r.withoutMarks.length,
      }));
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Mark Entry Status');
      XLSX.writeFile(
        wb,
        `unassigned_marks_${safeFileSlug(appliedExamTitle)}_${safeFileSlug(appliedYear)}.xlsx`
      );
      showToast('success', 'Excel downloaded successfully.');
    } catch (err) {
      console.error(err);
      showToast('error', 'Failed to export Excel.');
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadPdf = async () => {
    if (filteredRows.length === 0) return;
    setExporting('pdf');
    try {
      const trs = filteredRows
        .map(
          (r, idx) => `
            <tr style="background:${idx % 2 === 1 ? '#e9f6f3' : '#ffffff'};">
              <td style="border:1px solid #98d9cc;padding:6px;text-align:center;font-size:10.5px;font-weight:600;">${escapeHtml(r.sectionLabel)}</td>
              <td style="border:1px solid #98d9cc;padding:6px;text-align:center;font-size:10.5px;">${r.totalSubjects}</td>
              <td style="border:1px solid #98d9cc;padding:6px;text-align:left;font-size:9.5px;color:#14532d;">${escapeHtml(r.withMarks.join(', ') || '-')}</td>
              <td style="border:1px solid #98d9cc;padding:6px;text-align:center;font-size:10.5px;font-weight:700;color:#14532d;">${r.withMarks.length}</td>
              <td style="border:1px solid #98d9cc;padding:6px;text-align:left;font-size:9.5px;color:#991b1b;">${escapeHtml(r.withoutMarks.join(', ') || '-')}</td>
              <td style="border:1px solid #98d9cc;padding:6px;text-align:center;font-size:10.5px;font-weight:700;color:#991b1b;">${r.withoutMarks.length}</td>
            </tr>`
        )
        .join('');

      const html = `
        <div style="padding:18px 22px;color:#12343a;background:#ffffff;">
          <div style="text-align:center;margin-bottom:12px;border-bottom:2px solid #075a54;padding-bottom:8px;">
            <div style="font-size:19px;font-weight:700;color:#03312f;">${escapeHtml(institute.name)}</div>
            ${institute.address ? `<div style="font-size:11px;color:#334e54;">${escapeHtml(institute.address)}</div>` : ''}
            <div style="font-size:13px;font-weight:700;margin-top:6px;color:#075a54;">Mark Entry Status Report (Unassigned Marks)</div>
            <div style="font-size:10.5px;color:#4f6b70;margin-top:2px;">
              Year: ${escapeHtml(appliedYear)} &nbsp;|&nbsp; Department: ${escapeHtml(appliedDept)} &nbsp;|&nbsp; Exam: ${escapeHtml(appliedExamTitle)} &nbsp;|&nbsp; Total Records: ${filteredRows.length}
            </div>
          </div>
          <table style="width:100%;border-collapse:collapse;">
            <thead>
              <tr style="background:#075a54;color:#f0fbf8;">
                <th style="border:1px solid #075a54;padding:7px 5px;font-size:10px;width:14%;">SECTION</th>
                <th style="border:1px solid #075a54;padding:7px 5px;font-size:10px;width:8%;">TOTAL SUBJECTS</th>
                <th style="border:1px solid #075a54;padding:7px 5px;font-size:10px;width:30%;text-align:left;">SUBJECTS WITH MARKS</th>
                <th style="border:1px solid #075a54;padding:7px 5px;font-size:10px;width:9%;">COUNT</th>
                <th style="border:1px solid #075a54;padding:7px 5px;font-size:10px;width:30%;text-align:left;">SUBJECTS WITHOUT MARKS</th>
                <th style="border:1px solid #075a54;padding:7px 5px;font-size:10px;width:9%;">COUNT</th>
              </tr>
            </thead>
            <tbody>${trs}</tbody>
          </table>
        </div>`;

      await exportPagesToPdf(
        [html],
        `unassigned_marks_${safeFileSlug(appliedExamTitle)}_${safeFileSlug(appliedYear)}.pdf`,
        'landscape'
      );
      showToast('success', 'PDF downloaded successfully.');
    } catch (err) {
      console.error(err);
      showToast('error', 'Failed to export PDF.');
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast
        feedback={toast ? { type: toast.type, text: toast.message } : null}
        onClose={() => setToast(null)}
      />

      <FloatingSectionCard badge="Mark entry status">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px] gap-y-[14px]">
          <TealSelect
            label="Academic Year"
            required
            placeholder="Select academic year"
            options={yearOptions}
            value={academicYear}
            onChange={(val) => {
              setAcademicYear(val);
              setExamId('');
            }}
            clearable
          />

          <TealSelect
            label="Department"
            required
            placeholder="Select department"
            options={deptOptions}
            value={department}
            onChange={(val) => {
              setDepartment(val);
              setExamId('');
            }}
            clearable
          />

          <TealSelect
            label="Semester exams"
            required
            placeholder="Select exam"
            options={examOptions}
            value={examId}
            onChange={setExamId}
            clearable
          />
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={handleSearch}
          className="w-full min-h-[43px] mt-[14px] rounded-[8px] px-4 flex items-center justify-center gap-2 text-white text-[14px] font-semibold cursor-pointer transition-opacity hover:opacity-95 disabled:opacity-60 disabled:cursor-not-allowed"
          style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <SearchGlassIcon />}
          <span>{loading ? 'Searching...' : 'Search'}</span>
        </button>
      </FloatingSectionCard>

      <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] mt-[8px]">
        <div className="flex gap-2 w-full mb-2">
          <button
            type="button"
            disabled={filteredRows.length === 0 || exporting !== null}
            onClick={handleDownloadPdf}
            className="flex-1 min-h-[43px] rounded-[8px] px-3 flex items-center justify-center gap-2 text-white text-[14px] font-semibold cursor-pointer transition-opacity hover:opacity-95 disabled:opacity-60 disabled:cursor-not-allowed"
            style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
          >
            {exporting === 'pdf' ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <PdfFileIcon />}
            <span>Download PDF</span>
          </button>

          <button
            type="button"
            disabled={filteredRows.length === 0 || exporting !== null}
            onClick={handleDownloadExcel}
            className="flex-1 min-h-[43px] rounded-[8px] px-3 flex items-center justify-center gap-2 text-white text-[14px] font-semibold cursor-pointer transition-opacity hover:opacity-95 disabled:opacity-60 disabled:cursor-not-allowed"
            style={{ background: 'linear-gradient(135deg, #22a06b 0%, #146c43 100%)' }}
          >
            {exporting === 'excel' ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <ExcelFileIcon />
            )}
            <span>Download Excel</span>
          </button>
        </div>

        <div className="text-[14px] font-bold text-[#12343a]">
          Total records: {filteredRows.length}
        </div>
      </div>

      <input
        type="text"
        value={searchQuery}
        onChange={(e) => {
          setSearchQuery(e.target.value);
          setCurrentPage(1);
        }}
        placeholder="Search"
        className="h-[38px] rounded-[8px] border border-[#b9ddd5] bg-white px-[10.5px] my-2 w-full text-[13.5px] text-[#12343a] outline-none focus:border-[#0f8f7f] placeholder:text-[#7a9aa0]"
      />

      <div className="rounded-[16px] border border-[#98d9cc]/90 bg-white overflow-hidden">
        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-[#0f8f7f] text-[14px] font-medium">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>Loading mark entry status...</span>
          </div>
        ) : pageRows.length === 0 ? (
          <div className="p-4">
            <TealEmptyBox
              title={
                hasSearched
                  ? 'No matching records found.'
                  : 'Select the academic year, department and exam, then search.'
              }
              subtitle="There are no records to display."
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse">
                <thead>
                  <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                    <th className="py-3 px-3 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center w-[15%]">
                      SECTION
                    </th>
                    <th className="py-3 px-3 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center w-[10%]">
                      TOTAL SUBJECTS
                    </th>
                    <th className="py-3 px-3 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-left w-[27%]">
                      SUBJECTS WITH MARKS
                    </th>
                    <th className="py-3 px-3 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center w-[10%]">
                      SUBJECTS WITH MARKS (COUNT)
                    </th>
                    <th className="py-3 px-3 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-left w-[28%]">
                      SUBJECTS WITHOUT MARKS
                    </th>
                    <th className="py-3 px-3 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center w-[10%]">
                      SUBJECTS WITHOUT MARKS (COUNT)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((row, idx) => (
                    <tr
                      key={row.sectionKey}
                      className={`border-t border-[#d6eee8] ${idx % 2 === 1 ? 'bg-[#e1f5f0]/60' : 'bg-white'}`}
                    >
                      <td className="py-2.5 px-3 text-center text-[13px] font-medium text-[#12343a] align-middle">
                        {row.sectionLabel}
                      </td>
                      <td className="py-2.5 px-3 text-center text-[13px] font-semibold text-[#12343a] align-middle">
                        {row.totalSubjects}
                      </td>
                      <td className="py-2.5 px-2.5 text-left align-middle">
                        {row.withMarks.length === 0 ? (
                          <span className="text-[12px] text-[#64748b]">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-[4px]">
                            {row.withMarks.map((subj, sIdx) => (
                              <span
                                key={`${row.sectionKey}-w-${sIdx}`}
                                className="w-[49%] bg-[#dcfce7] rounded-[12px] px-[6px] py-[3px] text-[12px] text-[#14532d] text-center leading-tight break-words"
                              >
                                {subj}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center text-[13px] font-semibold text-[#14532d] align-middle">
                        {row.withMarks.length}
                      </td>
                      <td className="py-2.5 px-2.5 text-left align-middle">
                        {row.withoutMarks.length === 0 ? (
                          <span className="text-[12px] text-[#64748b]">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-[4px]">
                            {row.withoutMarks.map((subj, sIdx) => (
                              <span
                                key={`${row.sectionKey}-wo-${sIdx}`}
                                className="w-[49%] bg-[#fee2e2] rounded-[12px] px-[6px] py-[3px] text-[12px] text-[#991b1b] text-center leading-tight break-words"
                              >
                                {subj}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center text-[13px] font-semibold text-[#991b1b] align-middle">
                        {row.withoutMarks.length}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <TealPagination
              totalCount={filteredRows.length}
              rowsPerPage={rowsPerPage}
              currentPage={safePage}
              onRowsPerPageChange={(next) => {
                setRowsPerPage(next);
                setCurrentPage(1);
              }}
              onPageChange={setCurrentPage}
            />
          </>
        )}
      </div>
    </div>
  );
};

/* =====================================================================
 * 3. Pass-Fail Info (sem-rep-passfail)
 * ===================================================================== */

type PassFailTab = 'class' | 'section' | 'shift' | 'group';

const PASS_FAIL_TABS: Array<{
  id: PassFailTab;
  label: string;
  filterBadge: string;
  reportBadge: string;
  colLabel: string;
  nounPlural: string;
}> = [
  {
    id: 'class',
    label: 'Class info',
    filterBadge: 'Pass/fail info (class-wise)',
    reportBadge: 'Pass/fail report (class-wise)',
    colLabel: 'CLASS',
    nounPlural: 'classes',
  },
  {
    id: 'section',
    label: 'Section info',
    filterBadge: 'Pass/fail info (section-wise)',
    reportBadge: 'Pass/fail report (section-wise)',
    colLabel: 'SECTION',
    nounPlural: 'sections',
  },
  {
    id: 'shift',
    label: 'Shift info',
    filterBadge: 'Pass/fail info (shift-wise)',
    reportBadge: 'Pass/fail report (shift-wise)',
    colLabel: 'SHIFT',
    nounPlural: 'shifts',
  },
  {
    id: 'group',
    label: 'Group info',
    filterBadge: 'Pass/fail info (group-wise)',
    reportBadge: 'Pass/fail report (group-wise)',
    colLabel: 'GROUP',
    nounPlural: 'groups',
  },
];

interface PassFailRow {
  key: string;
  label: string;
  totalStudents: number;
  appeared: number;
  passed: number;
  failed: number;
  sortRank: number;
}

export const SemPassFailInfoPage: React.FC<SemReportSummaryPageProps> = ({
  institute,
  masterConfig,
  mappingsConfig,
  examSetup,
  students,
}) => {
  const yearOptions = useMemo(() => buildYearOptions(masterConfig), [masterConfig]);
  const deptOptions = useMemo(
    () => buildDeptOptions(masterConfig, mappingsConfig),
    [masterConfig, mappingsConfig]
  );

  const [activeTab, setActiveTab] = useState<PassFailTab>('class');
  const [academicYear, setAcademicYear] = useState(
    masterConfig.activeYear || yearOptions[0]?.value || ''
  );
  const [department, setDepartment] = useState('');
  const [examId, setExamId] = useState('');

  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState<'pdf' | 'excel' | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [cachedResults, setCachedResults] = useState<ExamResultDoc[]>([]);
  const [appliedYear, setAppliedYear] = useState('');
  const [appliedDept, setAppliedDept] = useState('');
  const [appliedExamTitle, setAppliedExamTitle] = useState('');
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const tabMeta = PASS_FAIL_TABS.find((t) => t.id === activeTab) || PASS_FAIL_TABS[0];

  const examList = useMemo(
    () => buildSemesterExams(examSetup.exams || [], academicYear, department),
    [examSetup.exams, academicYear, department]
  );

  const examOptions = useMemo<TealSelectOption[]>(
    () => examList.map((e) => ({ value: e.id, label: formatExamLabel(e.title) })),
    [examList]
  );

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast((prev) => (prev?.message === message ? null : prev)), 3500);
  };

  const handleSearch = async () => {
    if (!academicYear || !department || !examId) {
      showToast('error', 'Please select academic year, department and exam.');
      return;
    }

    setLoading(true);
    setHasSearched(true);
    setCurrentPage(1);
    const exam = examList.find((e) => e.id === examId);
    setAppliedYear(academicYear);
    setAppliedDept(department);
    setAppliedExamTitle(exam ? formatExamLabel(exam.title) : 'Semester Exam');

    try {
      const combos = buildSectionCombos(mappingsConfig, students, department, academicYear);
      const docs = await Promise.all(
        combos.map((combo) =>
          getExamResult(
            institute.id,
            makeResultId(examId, combo.className, combo.shift, combo.section)
          )
        )
      );
      setCachedResults(docs.filter((d): d is ExamResultDoc => d !== null));
    } catch (err) {
      console.error(err);
      showToast('error', 'Failed to load pass/fail report.');
    } finally {
      setLoading(false);
    }
  };

  const rows = useMemo<PassFailRow[]>(() => {
    if (!hasSearched) return [];

    const buckets = new Map<string, PassFailRow>();
    const ensure = (key: string, label: string, sortRank: number) => {
      let item = buckets.get(key);
      if (!item) {
        item = {
          key,
          label,
          totalStudents: 0,
          appeared: 0,
          passed: 0,
          failed: 0,
          sortRank,
        };
        buckets.set(key, item);
      }
      return item;
    };

    // Active students enrolled count
    const enrolledStudents = students.filter(
      (st) =>
        st.status === 'active' &&
        (!appliedYear || !st.academicYear || st.academicYear === appliedYear) &&
        (!appliedDept || !st.department || st.department === appliedDept)
    );

    for (const st of enrolledStudents) {
      const cls = st.className?.trim() || 'Unknown';
      const shift = st.shift?.trim() || 'Day';
      const section = st.section?.trim() || 'A';
      const group = st.group?.trim() || 'General';
      if (activeTab === 'class') {
        ensure(cls, cls, getClassSortRank(cls)).totalStudents += 1;
      } else if (activeTab === 'section') {
        const lbl = `${cls} - ${shift} - ${section}`;
        ensure(lbl, lbl, getClassSortRank(cls)).totalStudents += 1;
      } else if (activeTab === 'shift') {
        ensure(shift, shift, 0).totalStudents += 1;
      } else {
        ensure(group, group, 0).totalStudents += 1;
      }
    }

    // Aggregate exam results
    for (const docItem of cachedResults) {
      const cls = docItem.className?.trim() || 'Unknown';
      const shift = docItem.shift?.trim() || 'Day';
      const section = docItem.section?.trim() || 'A';
      for (const r of docItem.rows || []) {
        const appeared = r.subjects && Object.keys(r.subjects).length > 0;
        const group = r.group?.trim() || 'General';

        let bucket: PassFailRow;
        if (activeTab === 'class') {
          bucket = ensure(cls, cls, getClassSortRank(cls));
        } else if (activeTab === 'section') {
          const lbl = `${cls} - ${shift} - ${section}`;
          bucket = ensure(lbl, lbl, getClassSortRank(cls));
        } else if (activeTab === 'shift') {
          bucket = ensure(shift, shift, 0);
        } else {
          bucket = ensure(group, group, 0);
        }

        if (appeared) {
          bucket.appeared += 1;
          if (r.passed) bucket.passed += 1;
          else bucket.failed += 1;
        }
      }
    }

    return Array.from(buckets.values()).sort((a, b) => {
      if (a.sortRank !== b.sortRank) return a.sortRank - b.sortRank;
      return a.label.localeCompare(b.label);
    });
  }, [hasSearched, activeTab, students, appliedYear, appliedDept, cachedResults]);

  const totals = useMemo(() => {
    const enrolled = rows.reduce((s, r) => s + r.totalStudents, 0);
    const appeared = rows.reduce((s, r) => s + r.appeared, 0);
    const passed = rows.reduce((s, r) => s + r.passed, 0);
    const failed = rows.reduce((s, r) => s + r.failed, 0);
    const attendancePct = enrolled > 0 ? (appeared / enrolled) * 100 : 0;
    const passPct = appeared > 0 ? (passed / appeared) * 100 : 0;
    const failPct = appeared > 0 ? (failed / appeared) * 100 : 0;
    return { enrolled, appeared, passed, failed, attendancePct, passPct, failPct };
  }, [rows]);

  const totalPages = Math.max(1, Math.ceil(rows.length / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const pageRows = rows.slice((safePage - 1) * rowsPerPage, safePage * rowsPerPage);

  const handleDownloadExcel = async () => {
    if (rows.length === 0) return;
    setExporting('excel');
    try {
      const XLSX = await import('xlsx');
      const data = [
        ...rows.map((r) => ({
          [tabMeta.colLabel]: r.label,
          'TOTAL STUDENTS': r.totalStudents,
          APPEARED: r.appeared,
          PASSED: r.passed,
          'PASS RATE': r.appeared > 0 ? `${((r.passed / r.appeared) * 100).toFixed(2)}%` : '0.00%',
          FAILED: r.failed,
          'FAIL RATE': r.appeared > 0 ? `${((r.failed / r.appeared) * 100).toFixed(2)}%` : '0.00%',
        })),
        {
          [tabMeta.colLabel]: 'Institution total:',
          'TOTAL STUDENTS': totals.enrolled,
          APPEARED: totals.appeared,
          PASSED: totals.passed,
          'PASS RATE': `${totals.passPct.toFixed(2)}%`,
          FAILED: totals.failed,
          'FAIL RATE': `${totals.failPct.toFixed(2)}%`,
        },
      ];
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Pass-Fail Info');
      XLSX.writeFile(
        wb,
        `pass_fail_${activeTab}_${safeFileSlug(appliedExamTitle)}_${safeFileSlug(appliedYear)}.xlsx`
      );
      showToast('success', 'Excel downloaded successfully.');
    } catch (err) {
      console.error(err);
      showToast('error', 'Failed to export Excel.');
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadPdf = async () => {
    if (rows.length === 0) return;
    setExporting('pdf');
    try {
      const bodyRows = rows
        .map((r, idx) => {
          const pRate = r.appeared > 0 ? ((r.passed / r.appeared) * 100).toFixed(2) : '0.00';
          const fRate = r.appeared > 0 ? ((r.failed / r.appeared) * 100).toFixed(2) : '0.00';
          return `
            <tr style="background:${idx % 2 === 1 ? '#e9f6f3' : '#ffffff'};">
              <td style="border:1px solid #98d9cc;padding:7px 8px;text-align:left;font-size:11px;font-weight:600;">${escapeHtml(r.label)}</td>
              <td style="border:1px solid #98d9cc;padding:7px 6px;text-align:center;font-size:11px;">${r.totalStudents}</td>
              <td style="border:1px solid #98d9cc;padding:7px 6px;text-align:center;font-size:11px;">${r.appeared}</td>
              <td style="border:1px solid #98d9cc;padding:7px 6px;text-align:center;font-size:11px;color:#059669;font-weight:600;">${r.passed}</td>
              <td style="border:1px solid #98d9cc;padding:7px 6px;text-align:center;font-size:11px;color:#059669;font-weight:600;">${pRate}%</td>
              <td style="border:1px solid #98d9cc;padding:7px 6px;text-align:center;font-size:11px;color:#e11d48;font-weight:600;">${r.failed}</td>
              <td style="border:1px solid #98d9cc;padding:7px 6px;text-align:center;font-size:11px;color:#e11d48;font-weight:600;">${fRate}%</td>
            </tr>`;
        })
        .join('');

      const html = `
        <div style="padding:18px 22px;color:#12343a;background:#ffffff;">
          <div style="text-align:center;margin-bottom:12px;border-bottom:2px solid #075a54;padding-bottom:8px;">
            <div style="font-size:19px;font-weight:700;color:#03312f;">${escapeHtml(institute.name)}</div>
            ${institute.address ? `<div style="font-size:11px;color:#334e54;">${escapeHtml(institute.address)}</div>` : ''}
            <div style="font-size:13px;font-weight:700;margin-top:6px;color:#075a54;">${escapeHtml(tabMeta.reportBadge)}</div>
            <div style="font-size:10.5px;color:#4f6b70;margin-top:2px;">
              Year: ${escapeHtml(appliedYear)} &nbsp;|&nbsp; Department: ${escapeHtml(appliedDept)} &nbsp;|&nbsp; Exam: ${escapeHtml(appliedExamTitle)}
            </div>
          </div>
          <div style="display:flex;gap:10px;margin-bottom:12px;">
            <div style="flex:1;border:1px solid #b9ddd5;border-radius:8px;padding:8px 10px;">
              <div style="font-size:10px;color:#4f6b70;">Total enrolled</div>
              <div style="font-size:17px;font-weight:700;color:#000000;">${totals.enrolled}</div>
            </div>
            <div style="flex:1;border:1px solid #b9ddd5;border-radius:8px;padding:8px 10px;">
              <div style="font-size:10px;color:#4f6b70;">Total appeared</div>
              <div style="font-size:17px;font-weight:700;color:#000000;">${totals.appeared} (${totals.attendancePct.toFixed(2)}%)</div>
            </div>
            <div style="flex:1;border:1px solid #b9ddd5;border-radius:8px;padding:8px 10px;">
              <div style="font-size:10px;color:#4f6b70;">Total passed</div>
              <div style="font-size:17px;font-weight:700;color:#059669;">${totals.passed} (${totals.passPct.toFixed(2)}%)</div>
            </div>
            <div style="flex:1;border:1px solid #b9ddd5;border-radius:8px;padding:8px 10px;">
              <div style="font-size:10px;color:#4f6b70;">Total failed</div>
              <div style="font-size:17px;font-weight:700;color:#e11d48;">${totals.failed} (${totals.failPct.toFixed(2)}%)</div>
            </div>
          </div>
          <table style="width:100%;border-collapse:collapse;">
            <thead>
              <tr style="background:#075a54;color:#f0fbf8;">
                <th style="border:1px solid #075a54;padding:8px;font-size:10.5px;text-align:left;">${escapeHtml(tabMeta.colLabel)}</th>
                <th style="border:1px solid #075a54;padding:8px 6px;font-size:10.5px;">TOTAL STUDENTS</th>
                <th style="border:1px solid #075a54;padding:8px 6px;font-size:10.5px;">APPEARED</th>
                <th style="border:1px solid #075a54;padding:8px 6px;font-size:10.5px;">PASSED</th>
                <th style="border:1px solid #075a54;padding:8px 6px;font-size:10.5px;">PASS RATE</th>
                <th style="border:1px solid #075a54;padding:8px 6px;font-size:10.5px;">FAILED</th>
                <th style="border:1px solid #075a54;padding:8px 6px;font-size:10.5px;">FAIL RATE</th>
              </tr>
            </thead>
            <tbody>
              ${bodyRows}
              <tr style="background:#c5ebe2;font-weight:700;">
                <td style="border:1px solid #98d9cc;padding:8px;text-align:left;font-size:11px;">Institution total:</td>
                <td style="border:1px solid #98d9cc;padding:8px 6px;text-align:center;font-size:11px;">${totals.enrolled}</td>
                <td style="border:1px solid #98d9cc;padding:8px 6px;text-align:center;font-size:11px;">${totals.appeared}</td>
                <td style="border:1px solid #98d9cc;padding:8px 6px;text-align:center;font-size:11px;color:#059669;">${totals.passed}</td>
                <td style="border:1px solid #98d9cc;padding:8px 6px;text-align:center;font-size:11px;color:#059669;">${totals.passPct.toFixed(2)}%</td>
                <td style="border:1px solid #98d9cc;padding:8px 6px;text-align:center;font-size:11px;color:#e11d48;">${totals.failed}</td>
                <td style="border:1px solid #98d9cc;padding:8px 6px;text-align:center;font-size:11px;color:#e11d48;">${totals.failPct.toFixed(2)}%</td>
              </tr>
            </tbody>
          </table>
        </div>`;

      await exportPagesToPdf(
        [html],
        `pass_fail_${activeTab}_${safeFileSlug(appliedExamTitle)}_${safeFileSlug(appliedYear)}.pdf`,
        'portrait'
      );
      showToast('success', 'PDF downloaded successfully.');
    } catch (err) {
      console.error(err);
      showToast('error', 'Failed to export PDF.');
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast
        feedback={toast ? { type: toast.type, text: toast.message } : null}
        onClose={() => setToast(null)}
      />

      <div className="flex flex-wrap border-b border-[#b9ddd5] mb-2">
        {PASS_FAIL_TABS.map((tab) => {
          const active = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setCurrentPage(1);
              }}
              className={`h-[45px] px-[10px] -mb-px text-[14px] border-b-2 transition-colors cursor-pointer ${
                active
                  ? 'border-[#84cc16] font-bold text-[#12343a]'
                  : 'border-transparent font-medium text-[#12343a] hover:text-[#075a54]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <FloatingSectionCard badge={tabMeta.filterBadge}>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px] gap-y-[14px]">
          <TealSelect
            label="Academic Year"
            required
            placeholder="Select academic year"
            options={yearOptions}
            value={academicYear}
            onChange={(val) => {
              setAcademicYear(val);
              setExamId('');
            }}
            clearable
          />

          <TealSelect
            label="Department"
            required
            placeholder="Select department"
            options={deptOptions}
            value={department}
            onChange={(val) => {
              setDepartment(val);
              setExamId('');
            }}
            clearable
          />

          <TealSelect
            label="Exam"
            required
            placeholder="Select exam"
            options={examOptions}
            value={examId}
            onChange={setExamId}
            clearable
          />
        </div>

        <button
          type="button"
          disabled={loading || !academicYear || !department || !examId}
          onClick={handleSearch}
          className="w-full min-h-[43px] mt-[14px] rounded-[8px] px-4 flex items-center justify-center gap-2 text-white text-[14px] font-semibold cursor-pointer transition-opacity hover:opacity-95 disabled:opacity-60 disabled:cursor-not-allowed"
          style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <SearchGlassIcon />}
          <span>{loading ? 'Searching...' : 'Search'}</span>
        </button>
      </FloatingSectionCard>

      <div className="mt-[8px]">
        <FloatingSectionCard badge={tabMeta.reportBadge}>
          <div className="flex gap-2 w-full mb-2">
            <button
              type="button"
              disabled={rows.length === 0 || exporting !== null}
              onClick={handleDownloadExcel}
              className="flex-1 min-h-[43px] rounded-[8px] px-3 flex items-center justify-center gap-2 text-white text-[14px] font-semibold cursor-pointer transition-opacity hover:opacity-95 disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ background: 'linear-gradient(135deg, #22a06b 0%, #146c43 100%)' }}
            >
              {exporting === 'excel' ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <ExcelFileIcon />
              )}
              <span>Download Excel</span>
            </button>

            <button
              type="button"
              disabled={rows.length === 0 || exporting !== null}
              onClick={handleDownloadPdf}
              className="flex-1 min-h-[43px] rounded-[8px] px-3 flex items-center justify-center gap-2 text-white text-[14px] font-semibold cursor-pointer transition-opacity hover:opacity-95 disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
            >
              {exporting === 'pdf' ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <PdfFileIcon />
              )}
              <span>Download PDF</span>
            </button>
          </div>

          <div className="text-[13px] text-[#12343a] mb-2">Total found: {rows.length}</div>

          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-[#0f8f7f] text-[14px] font-medium">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>Loading pass/fail info...</span>
            </div>
          ) : rows.length === 0 ? (
            <TealEmptyBox
              title="Select the academic year, department and exam, then search."
              subtitle="There are no records to display."
            />
          ) : (
            <>
              <div className="flex flex-wrap gap-[10px] mb-3">
                <div className="flex-1 min-w-[160px] rounded-[12px] border border-[#b9ddd5] bg-[#f8fdfc] p-3">
                  <div className="text-[12px] text-[#4f6b70]">
                    Total enrolled · Across {rows.length} active {tabMeta.nounPlural}
                  </div>
                  <div className="text-[22px] font-bold text-black mt-1">{totals.enrolled}</div>
                </div>
                <div className="flex-1 min-w-[160px] rounded-[12px] border border-[#b9ddd5] bg-[#f8fdfc] p-3">
                  <div className="text-[12px] text-[#4f6b70]">
                    Total appeared · {totals.attendancePct.toFixed(2)}% exam attendance
                  </div>
                  <div className="text-[22px] font-bold text-black mt-1">{totals.appeared}</div>
                </div>
                <div className="flex-1 min-w-[160px] rounded-[12px] border border-[#b9ddd5] bg-[#f8fdfc] p-3">
                  <div className="text-[12px] text-[#4f6b70]">
                    Total passed · {totals.passPct.toFixed(2)}% overall pass rate
                  </div>
                  <div className="text-[22px] font-bold text-[#059669] mt-1">{totals.passed}</div>
                </div>
                <div className="flex-1 min-w-[160px] rounded-[12px] border border-[#b9ddd5] bg-[#f8fdfc] p-3">
                  <div className="text-[12px] text-[#4f6b70]">
                    Total failed · {totals.failPct.toFixed(2)}% fail rate
                  </div>
                  <div className="text-[22px] font-bold text-[#e11d48] mt-1">{totals.failed}</div>
                </div>
              </div>

              <div className="rounded-[16px] border border-[#98d9cc]/90 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[700px] border-collapse">
                    <thead>
                      <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                        <th className="py-3 px-3 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-left">
                          {tabMeta.colLabel}
                        </th>
                        <th className="py-3 px-3 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center">
                          TOTAL STUDENTS
                        </th>
                        <th className="py-3 px-3 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center">
                          APPEARED
                        </th>
                        <th className="py-3 px-3 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center">
                          PASSED
                        </th>
                        <th className="py-3 px-3 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center">
                          PASS RATE
                        </th>
                        <th className="py-3 px-3 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center">
                          FAILED
                        </th>
                        <th className="py-3 px-3 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center">
                          FAIL RATE
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {pageRows.map((r, idx) => {
                        const passRate = r.appeared > 0 ? (r.passed / r.appeared) * 100 : 0;
                        const failRate = r.appeared > 0 ? (r.failed / r.appeared) * 100 : 0;
                        return (
                          <tr
                            key={r.key}
                            className={`border-t border-[#d6eee8] ${idx % 2 === 1 ? 'bg-[#e1f5f0]/60' : 'bg-white'}`}
                          >
                            <td className="py-2.5 px-3 text-[13.5px] font-semibold text-[#12343a]">
                              {r.label}
                            </td>
                            <td className="py-2.5 px-3 text-center text-[13.5px] text-[#12343a]">
                              {r.totalStudents}
                            </td>
                            <td className="py-2.5 px-3 text-center text-[13.5px] text-[#12343a]">
                              {r.appeared}
                            </td>
                            <td className="py-2.5 px-3 text-center text-[13.5px] font-semibold text-[#059669]">
                              {r.passed}
                            </td>
                            <td className="py-2.5 px-3 text-center text-[13.5px] font-semibold text-[#059669]">
                              {passRate.toFixed(2)}%
                            </td>
                            <td className="py-2.5 px-3 text-center text-[13.5px] font-semibold text-[#e11d48]">
                              {r.failed}
                            </td>
                            <td className="py-2.5 px-3 text-center text-[13.5px] font-semibold text-[#e11d48]">
                              {failRate.toFixed(2)}%
                            </td>
                          </tr>
                        );
                      })}
                      <tr className="bg-[#c5ebe2] border-t border-[#98d9cc] font-bold">
                        <td className="py-2.5 px-3 text-[13.5px] text-[#0f2b30]">
                          Institution total:
                        </td>
                        <td className="py-2.5 px-3 text-center text-[13.5px] text-[#0f2b30]">
                          {totals.enrolled}
                        </td>
                        <td className="py-2.5 px-3 text-center text-[13.5px] text-[#0f2b30]">
                          {totals.appeared}
                        </td>
                        <td className="py-2.5 px-3 text-center text-[13.5px] text-[#059669]">
                          {totals.passed}
                        </td>
                        <td className="py-2.5 px-3 text-center text-[13.5px] text-[#059669]">
                          {totals.passPct.toFixed(2)}%
                        </td>
                        <td className="py-2.5 px-3 text-center text-[13.5px] text-[#e11d48]">
                          {totals.failed}
                        </td>
                        <td className="py-2.5 px-3 text-center text-[13.5px] text-[#e11d48]">
                          {totals.failPct.toFixed(2)}%
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <TealPagination
                  totalCount={rows.length}
                  rowsPerPage={rowsPerPage}
                  currentPage={safePage}
                  onRowsPerPageChange={(next) => {
                    setRowsPerPage(next);
                    setCurrentPage(1);
                  }}
                  onPageChange={setCurrentPage}
                />
              </div>
            </>
          )}
        </FloatingSectionCard>
      </div>
    </div>
  );
};

/* =====================================================================
 * 4. Grading Info (sem-rep-grading)
 * ===================================================================== */

type GradingType = 'Class' | 'Section' | 'Shift' | 'Group';

const GRADING_TYPE_OPTIONS: TealSelectOption[] = [
  { value: 'Class', label: 'Class' },
  { value: 'Section', label: 'Section' },
  { value: 'Shift', label: 'Shift' },
  { value: 'Group', label: 'Group' },
];

interface GradingRow {
  key: string;
  label: string;
  counts: Record<(typeof GRADES)[number], number>;
  total: number;
  sortRank: number;
}

function emptyGradeCounts(): Record<(typeof GRADES)[number], number> {
  return { 'A+': 0, A: 0, 'A-': 0, B: 0, C: 0, D: 0, F: 0 };
}

export const SemGradingInfoPage: React.FC<SemReportSummaryPageProps> = ({
  institute,
  masterConfig,
  mappingsConfig,
  examSetup,
  students,
}) => {
  const yearOptions = useMemo(() => buildYearOptions(masterConfig), [masterConfig]);
  const deptOptions = useMemo(
    () => buildDeptOptions(masterConfig, mappingsConfig),
    [masterConfig, mappingsConfig]
  );

  const [academicYear, setAcademicYear] = useState(
    masterConfig.activeYear || yearOptions[0]?.value || ''
  );
  const [department, setDepartment] = useState('');
  const [examId, setExamId] = useState('');
  const [summaryType, setSummaryType] = useState<GradingType>('Class');

  const [loading, setLoading] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [rows, setRows] = useState<GradingRow[]>([]);
  const [appliedType, setAppliedType] = useState<GradingType>('Class');
  const [appliedYear, setAppliedYear] = useState('');
  const [appliedDept, setAppliedDept] = useState('');
  const [appliedExamTitle, setAppliedExamTitle] = useState('');
  const [rowsPerPage, setRowsPerPage] = useState(50);
  const [currentPage, setCurrentPage] = useState(1);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const examList = useMemo(
    () => buildSemesterExams(examSetup.exams || [], academicYear, department),
    [examSetup.exams, academicYear, department]
  );

  const examOptions = useMemo<TealSelectOption[]>(
    () => examList.map((e) => ({ value: e.id, label: formatExamLabel(e.title) })),
    [examList]
  );

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast((prev) => (prev?.message === message ? null : prev)), 3500);
  };

  const handleSearch = async () => {
    if (!academicYear || !department || !examId || !summaryType) {
      showToast('error', 'Please fill in all required fields.');
      return;
    }

    setLoading(true);
    setHasSearched(true);
    setCurrentPage(1);
    const exam = examList.find((e) => e.id === examId);
    setAppliedType(summaryType);
    setAppliedYear(academicYear);
    setAppliedDept(department);
    setAppliedExamTitle(exam ? formatExamLabel(exam.title) : 'Semester Exam');

    try {
      const combos = buildSectionCombos(mappingsConfig, students, department, academicYear);
      const docs = await Promise.all(
        combos.map((combo) =>
          getExamResult(
            institute.id,
            makeResultId(examId, combo.className, combo.shift, combo.section)
          )
        )
      );

      const buckets = new Map<string, GradingRow>();
      const ensure = (key: string, label: string, sortRank: number) => {
        let item = buckets.get(key);
        if (!item) {
          item = { key, label, counts: emptyGradeCounts(), total: 0, sortRank };
          buckets.set(key, item);
        }
        return item;
      };

      for (const docItem of docs) {
        if (!docItem) continue;
        const cls = docItem.className?.trim() || 'Unknown';
        const shift = docItem.shift?.trim() || 'Day';
        const section = docItem.section?.trim() || 'A';

        for (const r of docItem.rows || []) {
          const grade = (r.letterGrade || '').trim().toUpperCase();
          if (!GRADES.includes(grade as (typeof GRADES)[number])) continue;

          const group = r.group?.trim() || 'General';
          let bucket: GradingRow;
          if (summaryType === 'Class') {
            bucket = ensure(cls, cls, getClassSortRank(cls));
          } else if (summaryType === 'Section') {
            const lbl = `${cls} - ${shift} - ${section}`;
            bucket = ensure(lbl, lbl, getClassSortRank(cls));
          } else if (summaryType === 'Shift') {
            bucket = ensure(shift, shift, 0);
          } else {
            bucket = ensure(group, group, 0);
          }

          bucket.counts[grade as (typeof GRADES)[number]] += 1;
          bucket.total += 1;
        }
      }

      const sorted = Array.from(buckets.values()).sort((a, b) => {
        if (a.sortRank !== b.sortRank) return a.sortRank - b.sortRank;
        return a.label.localeCompare(b.label);
      });
      setRows(sorted);
    } catch (err) {
      console.error(err);
      showToast('error', 'Failed to load grading summary.');
    } finally {
      setLoading(false);
    }
  };

  const totals = useMemo(() => {
    const counts = emptyGradeCounts();
    let total = 0;
    for (const r of rows) {
      for (const g of GRADES) counts[g] += r.counts[g];
      total += r.total;
    }
    return { counts, total };
  }, [rows]);

  const totalPages = Math.max(1, Math.ceil(rows.length / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const pageRows = rows.slice((safePage - 1) * rowsPerPage, safePage * rowsPerPage);

  const handleDownloadPdf = async () => {
    if (rows.length === 0) return;
    setExportingPdf(true);
    try {
      const colHeader = appliedType.toUpperCase();
      const bodyRows = rows
        .map(
          (r, idx) => `
            <tr style="background:${idx % 2 === 1 ? '#e9f6f3' : '#ffffff'};">
              <td style="border:1px solid #98d9cc;padding:7px 8px;text-align:left;font-size:11px;font-weight:600;">${escapeHtml(r.label)}</td>
              ${GRADES.map(
                (g) =>
                  `<td style="border:1px solid #98d9cc;padding:7px 6px;text-align:center;font-size:11px;">${r.counts[g]}</td>`
              ).join('')}
              <td style="border:1px solid #98d9cc;padding:7px 6px;text-align:center;font-size:11px;font-weight:700;">${r.total}</td>
            </tr>`
        )
        .join('');

      const html = `
        <div style="padding:18px 22px;color:#12343a;background:#ffffff;">
          <div style="text-align:center;margin-bottom:12px;border-bottom:2px solid #075a54;padding-bottom:8px;">
            <div style="font-size:19px;font-weight:700;color:#03312f;">${escapeHtml(institute.name)}</div>
            ${institute.address ? `<div style="font-size:11px;color:#334e54;">${escapeHtml(institute.address)}</div>` : ''}
            <div style="font-size:13px;font-weight:700;margin-top:6px;color:#075a54;">Grading Summary Report (${escapeHtml(appliedType)}-wise)</div>
            <div style="font-size:10.5px;color:#4f6b70;margin-top:2px;">
              Year: ${escapeHtml(appliedYear)} &nbsp;|&nbsp; Department: ${escapeHtml(appliedDept)} &nbsp;|&nbsp; Exam: ${escapeHtml(appliedExamTitle)}
            </div>
          </div>
          <table style="width:100%;border-collapse:collapse;">
            <thead>
              <tr style="background:#075a54;color:#f0fbf8;">
                <th style="border:1px solid #075a54;padding:8px;font-size:10.5px;text-align:left;">${escapeHtml(colHeader)}</th>
                ${GRADES.map(
                  (g) =>
                    `<th style="border:1px solid #075a54;padding:8px 6px;font-size:10.5px;text-align:center;">${g}</th>`
                ).join('')}
                <th style="border:1px solid #075a54;padding:8px 6px;font-size:10.5px;text-align:center;">TOTAL</th>
              </tr>
            </thead>
            <tbody>
              ${bodyRows}
              <tr style="background:#c5ebe2;font-weight:700;">
                <td style="border:1px solid #98d9cc;padding:8px;text-align:left;font-size:11px;">Total</td>
                ${GRADES.map(
                  (g) =>
                    `<td style="border:1px solid #98d9cc;padding:8px 6px;text-align:center;font-size:11px;">${totals.counts[g]}</td>`
                ).join('')}
                <td style="border:1px solid #98d9cc;padding:8px 6px;text-align:center;font-size:11px;">${totals.total}</td>
              </tr>
            </tbody>
          </table>
        </div>`;

      await exportPagesToPdf(
        [html],
        `grading_summary_${appliedType.toLowerCase()}_${safeFileSlug(appliedExamTitle)}_${safeFileSlug(appliedYear)}.pdf`,
        'portrait'
      );
      showToast('success', 'PDF downloaded successfully.');
    } catch (err) {
      console.error(err);
      showToast('error', 'Failed to export PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast
        feedback={toast ? { type: toast.type, text: toast.message } : null}
        onClose={() => setToast(null)}
      />

      <FloatingSectionCard badge="Grading summary">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px] gap-y-[14px]">
          <TealSelect
            label="Academic Year"
            required
            placeholder="Select academic year"
            options={yearOptions}
            value={academicYear}
            onChange={(val) => {
              setAcademicYear(val);
              setExamId('');
            }}
            clearable
          />

          <TealSelect
            label="Department"
            required
            placeholder="Select department"
            options={deptOptions}
            value={department}
            onChange={(val) => {
              setDepartment(val);
              setExamId('');
            }}
            clearable
          />

          <TealSelect
            label="Semester exams"
            required
            placeholder="Select exam"
            options={examOptions}
            value={examId}
            onChange={setExamId}
            clearable
          />

          <TealSelect
            label="Type"
            required
            placeholder="Select type"
            options={GRADING_TYPE_OPTIONS}
            value={summaryType}
            onChange={(val) => setSummaryType((val as GradingType) || 'Class')}
          />
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={handleSearch}
          className="w-full min-h-[43px] mt-[14px] rounded-[8px] px-4 flex items-center justify-center gap-2 text-white text-[14px] font-semibold cursor-pointer transition-opacity hover:opacity-95 disabled:opacity-60 disabled:cursor-not-allowed"
          style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <SearchGlassIcon />}
          <span>{loading ? 'Searching...' : 'Search'}</span>
        </button>
      </FloatingSectionCard>

      <div className="mt-[8px]">
        <FloatingSectionCard badge="Grading summary list">
          <button
            type="button"
            disabled={rows.length === 0 || exportingPdf}
            onClick={handleDownloadPdf}
            className="w-full min-h-[43px] mb-3 rounded-[8px] px-4 flex items-center justify-center gap-2 text-white text-[14px] font-semibold cursor-pointer transition-opacity hover:opacity-95 disabled:opacity-60 disabled:cursor-not-allowed"
            style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
          >
            {exportingPdf ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <PdfFileIcon />}
            <span>Download PDF</span>
          </button>

          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-[#0f8f7f] text-[14px] font-medium">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>Loading grading summary...</span>
            </div>
          ) : rows.length === 0 ? (
            <TealEmptyBox
              title={
                hasSearched
                  ? 'No processed grading records found for the selected exam.'
                  : 'Select the academic year, department, exam and type, then search.'
              }
              subtitle="There are no records to display."
            />
          ) : (
            <div className="rounded-[16px] border border-[#98d9cc]/90 bg-white overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse">
                  <thead>
                    <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                      <th className="py-3 px-3 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-left">
                        {appliedType.toUpperCase()}
                      </th>
                      {GRADES.map((g) => (
                        <th
                          key={g}
                          className="py-3 px-3 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center"
                        >
                          {g}
                        </th>
                      ))}
                      <th className="py-3 px-3 text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] text-center">
                        TOTAL
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((r, idx) => (
                      <tr
                        key={r.key}
                        className={`border-t border-[#d6eee8] ${idx % 2 === 1 ? 'bg-[#e1f5f0]/60' : 'bg-white'}`}
                      >
                        <td className="py-2.5 px-3 text-[13.5px] font-semibold text-[#12343a]">
                          {r.label}
                        </td>
                        {GRADES.map((g) => (
                          <td
                            key={`${r.key}-${g}`}
                            className="py-2.5 px-3 text-center text-[13.5px] text-[#12343a]"
                          >
                            {r.counts[g]}
                          </td>
                        ))}
                        <td className="py-2.5 px-3 text-center text-[13.5px] font-bold text-[#12343a]">
                          {r.total}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-[#c5ebe2] border-t border-[#98d9cc] font-bold">
                      <td className="py-2.5 px-3 text-[13.5px] text-[#0f2b30]">Total</td>
                      {GRADES.map((g) => (
                        <td
                          key={`total-${g}`}
                          className="py-2.5 px-3 text-center text-[13.5px] text-[#0f2b30]"
                        >
                          {totals.counts[g]}
                        </td>
                      ))}
                      <td className="py-2.5 px-3 text-center text-[13.5px] text-[#0f2b30]">
                        {totals.total}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <TealPagination
                totalCount={rows.length}
                rowsPerPage={rowsPerPage}
                currentPage={safePage}
                onRowsPerPageChange={(next) => {
                  setRowsPerPage(next);
                  setCurrentPage(1);
                }}
                onPageChange={setCurrentPage}
              />
            </div>
          )}
        </FloatingSectionCard>
      </div>
    </div>
  );
};
