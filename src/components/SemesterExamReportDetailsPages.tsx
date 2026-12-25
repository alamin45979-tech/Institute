import React, { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { getExamResult, makeResultId } from '../services/examService';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  ExamResultDoc,
  ExamResultSubjectCol,
  ExamSetupPayload,
  ExamStudentSubjectBreakdown,
  ExamStudentTabulationRow,
  ExamTermRecord,
  Institute,
  StudentRecord,
  SubjectsPayload,
} from '../types/portal';
import {
  FloatingSectionCard,
  TealEmptyBox,
  TealPagination,
  TealSelect,
  TealToast,
  getClassSortRank,
  sortClassesSequentially,
  stripDuplicateYearSuffix,
  type TealSelectOption,
} from './TealFormPrimitives';

export interface SemReportDetailsPageProps {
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

const GENDER_OPTIONS: TealSelectOption[] = [
  { value: 'Male', label: 'Male' },
  { value: 'Female', label: 'Female' },
];

const RELIGION_OPTIONS: TealSelectOption[] = [
  { value: 'Islam', label: 'Islam' },
  { value: 'Hinduism', label: 'Hinduism' },
  { value: 'Christianity', label: 'Christianity' },
  { value: 'Buddhism', label: 'Buddhism' },
];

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
        existing.groups = Array.from(new Set([...existing.groups, ...rowGroups]));
      }
    }
  }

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

function buildUniqueClassOptions(combos: SectionCombo[]): TealSelectOption[] {
  const set = new Set<string>();
  for (const c of combos) {
    if (c.className) set.add(c.className);
  }
  return sortClassesSequentially(Array.from(set)).map((c) => ({ value: c, label: c }));
}

function buildUniqueShiftOptions(combos: SectionCombo[], className?: string): TealSelectOption[] {
  const set = new Set<string>();
  for (const c of combos) {
    if (className && c.className !== className) continue;
    if (c.shift) set.add(c.shift);
  }
  return Array.from(set)
    .sort((a, b) => a.localeCompare(b))
    .map((s) => ({ value: s, label: s }));
}

function buildUniqueGroupOptions(
  combos: SectionCombo[],
  students: StudentRecord[],
  academicYear: string,
  department: string,
  className?: string,
  shift?: string
): TealSelectOption[] {
  const set = new Set<string>();
  for (const c of combos) {
    if (className && c.className !== className) continue;
    if (shift && c.shift !== shift) continue;
    for (const g of c.groups) {
      if (g?.trim()) set.add(g.trim());
    }
  }
  for (const st of students) {
    if (st.status !== 'active') continue;
    if (academicYear && st.academicYear && st.academicYear !== academicYear) continue;
    if (department && st.department && st.department !== department) continue;
    if (className && st.className !== className) continue;
    if (shift && (st.shift || 'Day') !== shift) continue;
    if (st.group?.trim()) set.add(st.group.trim());
  }
  if (set.size === 0) set.add('Common');
  return Array.from(set)
    .sort((a, b) => a.localeCompare(b))
    .map((g) => ({ value: g, label: g }));
}

function buildStudentLookup(students: StudentRecord[]) {
  const byId = new Map<string, StudentRecord>();
  const byCode = new Map<string, StudentRecord>();
  for (const st of students) {
    if (st.id) byId.set(st.id, st);
    if (st.studentCode) byCode.set(st.studentCode.trim(), st);
  }
  return { byId, byCode };
}

function normalizeGender(raw?: string): 'Male' | 'Female' | '' {
  const g = (raw || '').trim().toLowerCase();
  if (!g) return '';
  if (g === 'male' || g === 'boy' || g === 'm' || g.includes('ছেলে') || g.includes('পুরুষ')) return 'Male';
  if (g === 'female' || g === 'girl' || g === 'f' || g.includes('মেয়ে') || g.includes('মেয়ে') || g.includes('মহিলা')) return 'Female';
  return '';
}

function normalizeReligion(raw?: string): 'Islam' | 'Hinduism' | 'Christianity' | 'Buddhism' | '' {
  const r = (raw || '').trim().toLowerCase();
  if (!r) return '';
  if (r.includes('islam') || r.includes('muslim') || r.includes('ইসলাম')) return 'Islam';
  if (r.includes('hindu') || r.includes('হিন্দু')) return 'Hinduism';
  if (r.includes('christ') || r.includes('খ্রি')) return 'Christianity';
  if (r.includes('buddh') || r.includes('বৌদ্ধ')) return 'Buddhism';
  return '';
}

function compareRoll(aRoll: string, bRoll: string): number {
  const ra = Number(aRoll);
  const rb = Number(bRoll);
  const aNum = Number.isFinite(ra) && ra > 0;
  const bNum = Number.isFinite(rb) && rb > 0;
  if (aNum && bNum && ra !== rb) return ra - rb;
  return String(aRoll || '').localeCompare(String(bRoll || ''));
}

function formatTwoDecimals(val: number): string {
  return Number.isFinite(val) ? val.toFixed(2) : '0.00';
}

function formatCompactMark(val: number): string {
  if (!Number.isFinite(val)) return '0';
  return Number.isInteger(val) ? String(val) : val.toFixed(2);
}

function safeFileSlug(raw: string): string {
  return (raw || 'report')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

async function loadResultsForCombos(
  instituteId: string,
  examId: string,
  combos: SectionCombo[]
): Promise<ExamResultDoc[]> {
  const fetched = await Promise.all(
    combos.map((c) => getExamResult(instituteId, makeResultId(examId, c.className, c.shift, c.section)))
  );
  return fetched.filter((doc): doc is ExamResultDoc => Boolean(doc));
}

interface FailedSubjectDetail {
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  written: number;
  mcq: number;
  practical: number;
  total: number;
  grade: string;
  gpa: number;
  absent: boolean;
  isFourth: boolean;
}

function getFailedSubjectsForRow(
  row: ExamStudentTabulationRow,
  subjectCols: ExamResultSubjectCol[],
  excludeFourth: boolean
): FailedSubjectDetail[] {
  const colMap = new Map<string, ExamResultSubjectCol>();
  for (const col of subjectCols) {
    colMap.set(col.subjectId, col);
  }
  const failed: FailedSubjectDetail[] = [];
  const entries = Object.entries(row.subjects || {}) as Array<[string, ExamStudentSubjectBreakdown]>;
  for (const [subjectId, sub] of entries) {
    if (!sub || sub.passed) continue;
    const col = colMap.get(subjectId);
    const isFourth = Boolean(sub.fourthSubject) || col?.subjectType === 'Optional (4th)';
    if (excludeFourth && isFourth) continue;
    failed.push({
      subjectId,
      subjectCode: col?.subjectCode || '',
      subjectName: col?.subjectName || subjectId,
      written: Number(sub.written || 0),
      mcq: Number(sub.mcq || 0),
      practical: Number(sub.practical || 0),
      total: Number(sub.total || 0),
      grade: sub.absent ? 'Abs' : sub.grade || 'F',
      gpa: Number(sub.gpa || 0),
      absent: Boolean(sub.absent),
      isFourth,
    });
  }
  return failed.sort((a, b) => a.subjectName.localeCompare(b.subjectName));
}

function formatBreakdownParts(sub: FailedSubjectDetail): string {
  if (sub.absent) return 'Absent';
  if (sub.written > 0 || sub.mcq > 0 || sub.practical > 0) {
    const parts = [`WR: ${formatCompactMark(sub.written)}`, `MCQ: ${formatCompactMark(sub.mcq)}`];
    if (sub.practical > 0) parts.push(`PR: ${formatCompactMark(sub.practical)}`);
    return parts.join(', ');
  }
  return `Marks: ${formatCompactMark(sub.total)}`;
}

async function exportPagesToPdf(
  pageHtmlList: string[],
  filename: string,
  orientation: 'portrait' | 'landscape' = 'landscape'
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

function buildPdfHeaderHtml(institute: Institute, title: string, metaLine: string): string {
  const logoHtml = institute.logoDataUrl
    ? `<img src="${escapeHtml(institute.logoDataUrl)}" alt="" style="width:52px;height:52px;object-fit:contain;border-radius:6px;flex-shrink:0;" crossorigin="anonymous" />`
    : '';
  return `
    <div style="display:flex;align-items:center;justify-content:center;gap:14px;padding-bottom:10px;border-bottom:2px solid #075a54;margin-bottom:12px;">
      ${logoHtml}
      <div style="text-align:center;">
        <div style="font-size:20px;font-weight:700;color:#03312f;line-height:1.25;">${escapeHtml(institute.name)}</div>
        ${institute.address ? `<div style="font-size:11px;color:#475569;margin-top:2px;">${escapeHtml(institute.address)}</div>` : ''}
        <div style="display:inline-block;margin-top:6px;padding:3px 14px;border-radius:999px;background:#075a54;color:#ffffff;font-size:12px;font-weight:700;">${escapeHtml(title)}</div>
        <div style="font-size:11px;color:#334155;margin-top:4px;font-weight:500;">${escapeHtml(metaLine)}</div>
      </div>
    </div>
  `;
}

/* =====================================================================
 * Exact SVG icons from uploaded HTML snapshots
 * ===================================================================== */

const SearchGlassIcon: React.FC = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" className="shrink-0">
    <circle cx="11" cy="11" r="7" stroke="#ffffff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M20 20L16 16" stroke="#ffffff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const DownloadTrayIcon: React.FC = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" className="shrink-0">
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
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M14 2V8H20" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M8 15H10.5M8 18H16M8 12H12" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

const ExcelFileIcon: React.FC = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" className="shrink-0">
    <path
      d="M14 2H6C4.89543 2 4 2.89543 4 4V20C4 21.1046 4.89543 22 6 22H18C19.1046 22 20 21.1046 20 20V8L14 2Z"
      stroke="#ffffff"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M14 2V8H20" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M9 13L15 19M15 13L9 19" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

const CheckMarkIcon: React.FC = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
    <path d="M5 13L9.5 17.5L19 7" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/* =====================================================================
 * 1. MERIT LIST PAGE (sem-rep-merit-list)
 * ===================================================================== */

type MeritTabId = 'class' | 'section' | 'shift' | 'group' | 'shift_group' | 'gender' | 'religion';

const MERIT_TABS: Array<{ id: MeritTabId; label: string; badge: string }> = [
  { id: 'class', label: 'Class-wise', badge: 'Class-wise merit list' },
  { id: 'section', label: 'Section-wise', badge: 'Section-wise merit list' },
  { id: 'shift', label: 'Shift-wise', badge: 'Shift-wise merit list' },
  { id: 'group', label: 'Group-wise', badge: 'Group-wise merit list' },
  { id: 'shift_group', label: 'Shift and group-wise', badge: 'Shift and group-wise merit list' },
  { id: 'gender', label: 'Gender-wise', badge: 'Gender-wise merit list' },
  { id: 'religion', label: 'Religion-wise', badge: 'Religion-wise merit list' },
];

interface MeritDisplayRow {
  key: string;
  meritPosition: string;
  meritSortVal: number;
  studentCode: string;
  name: string;
  roll: string;
  classShiftSection: string;
  group: string;
  totalObtained: number;
  gpa: number;
  letterGrade: string;
  passed: boolean;
}

export const SemMeritListPage: React.FC<SemReportDetailsPageProps> = ({
  institute,
  masterConfig,
  mappingsConfig,
  examSetup,
  students,
}) => {
  const yearOptions = useMemo(() => buildYearOptions(masterConfig), [masterConfig]);
  const deptOptions = useMemo(() => buildDeptOptions(masterConfig, mappingsConfig), [masterConfig, mappingsConfig]);

  const [activeTab, setActiveTab] = useState<MeritTabId>('class');
  const [academicYear, setAcademicYear] = useState(masterConfig.activeYear || yearOptions[0]?.value || '');
  const [department, setDepartment] = useState('');
  const [className, setClassName] = useState('');
  const [sectionKey, setSectionKey] = useState('');
  const [shift, setShift] = useState('');
  const [group, setGroup] = useState('');
  const [gender, setGender] = useState('');
  const [religion, setReligion] = useState('');
  const [examId, setExamId] = useState('');

  const [loading, setLoading] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [searched, setSearched] = useState(false);
  const [rows, setRows] = useState<MeritDisplayRow[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [rowsPerPage, setRowsPerPage] = useState(15);
  const [currentPage, setCurrentPage] = useState(1);
  const [appliedMeta, setAppliedMeta] = useState<{ title: string; subtitle: string; slug: string } | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const tabMeta = MERIT_TABS.find((t) => t.id === activeTab) || MERIT_TABS[0];

  const sectionCombos = useMemo(
    () => buildSectionCombos(mappingsConfig, students, department, academicYear),
    [mappingsConfig, students, department, academicYear]
  );

  const classOptions = useMemo(() => buildUniqueClassOptions(sectionCombos), [sectionCombos]);

  const shiftOptions = useMemo(
    () => buildUniqueShiftOptions(sectionCombos, activeTab === 'shift_group' ? className : undefined),
    [sectionCombos, activeTab, className]
  );

  const groupOptions = useMemo(
    () =>
      buildUniqueGroupOptions(
        sectionCombos,
        students,
        academicYear,
        department,
        className || undefined,
        activeTab === 'shift_group' ? shift || undefined : undefined
      ),
    [sectionCombos, students, academicYear, department, className, activeTab, shift]
  );

  const sectionOptions = useMemo<TealSelectOption[]>(
    () => sectionCombos.map((c) => ({ value: c.value, label: c.label })),
    [sectionCombos]
  );

  const examOptions = useMemo<TealSelectOption[]>(
    () =>
      buildSemesterExams(examSetup.exams || [], academicYear, department).map((e) => ({
        value: e.id,
        label: formatExamLabel(e.title),
      })),
    [examSetup.exams, academicYear, department]
  );

  const canSearch = useMemo(() => {
    if (!academicYear || !department || !examId) return false;
    switch (activeTab) {
      case 'class':
        return Boolean(className);
      case 'section':
        return Boolean(sectionKey);
      case 'shift':
        return Boolean(shift);
      case 'group':
        return Boolean(className && group);
      case 'shift_group':
        return Boolean(className && shift && group);
      case 'gender':
        return Boolean(className && gender);
      case 'religion':
        return Boolean(className && religion);
      default:
        return false;
    }
  }, [academicYear, department, examId, activeTab, className, sectionKey, shift, group, gender, religion]);

  const handleTabChange = (nextTab: MeritTabId) => {
    if (nextTab === activeTab) return;
    setActiveTab(nextTab);
    setClassName('');
    setSectionKey('');
    setShift('');
    setGroup('');
    setGender('');
    setReligion('');
    setSearched(false);
    setRows([]);
    setSearchQuery('');
    setCurrentPage(1);
    setAppliedMeta(null);
    setToast(null);
  };

  const handleSearch = async () => {
    if (!canSearch) return;
    setLoading(true);
    setToast(null);
    setSearched(true);
    setCurrentPage(1);
    setSearchQuery('');

    try {
      const targetCombos = sectionCombos.filter((c) => {
        if (activeTab === 'section') return c.value === sectionKey;
        if (activeTab === 'shift') return c.shift === shift;
        if (activeTab === 'shift_group') return c.className === className && c.shift === shift;
        return c.className === className;
      });

      if (targetCombos.length === 0) {
        setRows([]);
        setToast({ type: 'error', text: 'No active class-shift-section matched your selection.' });
        return;
      }

      const docs = await loadResultsForCombos(institute.id, examId, targetCombos);
      if (docs.length === 0) {
        setRows([]);
        setToast({ type: 'error', text: 'No processed results found. Please run Result Process first.' });
        return;
      }

      const studentLookup = buildStudentLookup(students);
      const collected: Array<{
        doc: ExamResultDoc;
        row: ExamStudentTabulationRow;
        matchedGroup: string;
        studentGender: string;
        studentReligion: string;
      }> = [];

      for (const doc of docs) {
        for (const r of doc.rows || []) {
          const st =
            studentLookup.byId.get(r.studentId) ||
            (r.studentCode ? studentLookup.byCode.get(r.studentCode.trim()) : undefined);
          const matchedGroup = (r.group || st?.group || 'Common').trim();
          const studentGender = normalizeGender(st?.gender);
          const studentReligion = normalizeReligion(st?.religion);

          if ((activeTab === 'group' || activeTab === 'shift_group') && matchedGroup !== group) continue;
          if (activeTab === 'gender' && studentGender !== gender) continue;
          if (activeTab === 'religion' && studentReligion !== religion) continue;

          collected.push({ doc, row: r, matchedGroup, studentGender, studentReligion });
        }
      }

      // Merit list displays passed students ranked by merit, then failed students if none?
      // Standard Edumate merit list shows passed students sorted by GPA desc, Total desc, Roll asc
      const passedItems = collected.filter((it) => it.row.passed);
      const useStoredMerit = activeTab === 'class' || activeTab === 'section';

      passedItems.sort((a, b) => {
        if (useStoredMerit && a.row.meritPosition > 0 && b.row.meritPosition > 0 && a.row.meritPosition !== b.row.meritPosition) {
          return a.row.meritPosition - b.row.meritPosition;
        }
        if (b.row.gpa !== a.row.gpa) return b.row.gpa - a.row.gpa;
        if (b.row.totalObtained !== a.row.totalObtained) return b.row.totalObtained - a.row.totalObtained;
        return compareRoll(a.row.roll, b.row.roll);
      });

      const formatted: MeritDisplayRow[] = passedItems.map((it, idx) => {
        const meritNum = useStoredMerit && it.row.meritPosition > 0 ? it.row.meritPosition : idx + 1;
        return {
          key: `${it.doc.resultId}__${it.row.studentId || it.row.studentCode || idx}`,
          meritPosition: String(meritNum),
          meritSortVal: meritNum,
          studentCode: it.row.studentCode || it.row.studentId,
          name: it.row.name,
          roll: it.row.roll,
          classShiftSection: `${it.doc.className} - ${it.doc.shift} - ${it.doc.section}`,
          group: it.matchedGroup || 'Common',
          totalObtained: Number(it.row.totalObtained || 0),
          gpa: Number(it.row.gpa || 0),
          letterGrade: it.row.letterGrade || '-',
          passed: Boolean(it.row.passed),
        };
      });

      const examLabel = examOptions.find((e) => e.value === examId)?.label || 'Exam';
      const scopeParts: string[] = [`Year: ${academicYear}`, `Dept: ${department}`, `Exam: ${examLabel}`];
      if (activeTab === 'section') {
        const secLabel = sectionOptions.find((s) => s.value === sectionKey)?.label || '';
        if (secLabel) scopeParts.push(`Section: ${secLabel}`);
      } else {
        if (className && activeTab !== 'shift') scopeParts.push(`Class: ${className}`);
        if ((activeTab === 'shift' || activeTab === 'shift_group') && shift) scopeParts.push(`Shift: ${shift}`);
        if ((activeTab === 'group' || activeTab === 'shift_group') && group) scopeParts.push(`Group: ${group}`);
        if (activeTab === 'gender' && gender) scopeParts.push(`Gender: ${gender}`);
        if (activeTab === 'religion' && religion) scopeParts.push(`Religion: ${religion}`);
      }

      setRows(formatted);
      setAppliedMeta({
        title: tabMeta.badge,
        subtitle: scopeParts.join('  |  '),
        slug: safeFileSlug(`${tabMeta.badge}_${academicYear}_${examLabel}`),
      });
    } catch (err) {
      setRows([]);
      setToast({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load merit list.',
      });
    } finally {
      setLoading(false);
    }
  };

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.meritPosition.toLowerCase().includes(q) ||
        r.studentCode.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.roll.toLowerCase().includes(q) ||
        r.classShiftSection.toLowerCase().includes(q) ||
        r.group.toLowerCase().includes(q) ||
        r.letterGrade.toLowerCase().includes(q)
    );
  }, [rows, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(
    () => filteredRows.slice((safePage - 1) * rowsPerPage, safePage * rowsPerPage),
    [filteredRows, safePage, rowsPerPage]
  );

  const handleDownloadPdf = async () => {
    if (filteredRows.length === 0 || !appliedMeta) return;
    setExportingPdf(true);
    try {
      const tableRowsHtml = filteredRows
        .map(
          (r, i) => `
          <tr style="background:${i % 2 === 1 ? '#e8f6f2' : '#ffffff'};">
            <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;font-weight:700;color:#03312f;">${escapeHtml(r.meritPosition)}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;">${escapeHtml(r.studentCode)}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 7px;text-align:left;font-weight:600;">${escapeHtml(r.name)}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;">${escapeHtml(r.roll)}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;">${escapeHtml(r.classShiftSection)}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;">${escapeHtml(r.group)}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;">${escapeHtml(formatTwoDecimals(r.totalObtained))}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;font-weight:600;">${escapeHtml(formatTwoDecimals(r.gpa))}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;font-weight:600;">${escapeHtml(r.letterGrade)}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;font-weight:700;color:${r.passed ? '#16a34a' : '#dc2626'};">${r.passed ? 'Pass' : 'Fail'}</td>
          </tr>`
        )
        .join('');

      const html = `
        <div style="padding:18px 20px;background:#ffffff;color:#12343a;">
          ${buildPdfHeaderHtml(institute, appliedMeta.title, `${appliedMeta.subtitle}  |  Total: ${filteredRows.length}`)}
          <table style="width:100%;border-collapse:collapse;font-size:11px;">
            <thead>
              <tr style="background:#075a54;color:#ffffff;">
                <th style="border:1px solid #075a54;padding:7px 5px;">Merit Position</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">Student ID</th>
                <th style="border:1px solid #075a54;padding:7px 7px;text-align:left;">Student Name</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">Roll No.</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">Class-Shift-Section</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">Group</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">Total Marks</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">GPA</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">Letter Grade</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">Result</th>
              </tr>
            </thead>
            <tbody>${tableRowsHtml}</tbody>
          </table>
        </div>
      `;

      await exportPagesToPdf([html], `${appliedMeta.slug}.pdf`, 'landscape');
      setToast({ type: 'success', text: 'Merit list PDF downloaded.' });
    } catch {
      setToast({ type: 'error', text: 'Could not generate PDF. Please try again.' });
    } finally {
      setExportingPdf(false);
    }
  };

  const handleDownloadExcel = async () => {
    if (filteredRows.length === 0 || !appliedMeta) return;
    setExportingExcel(true);
    try {
      const XLSX = await import('xlsx');
      const headers = [
        'Merit Position',
        'Student ID',
        'Student Name',
        'Roll No.',
        'Class-Shift-Section',
        'Group',
        'Total Marks',
        'GPA',
        'Letter Grade',
        'Result',
      ];
      const body = filteredRows.map((r) => [
        Number(r.meritPosition) || r.meritPosition,
        r.studentCode,
        r.name,
        r.roll,
        r.classShiftSection,
        r.group,
        Number(formatTwoDecimals(r.totalObtained)),
        Number(formatTwoDecimals(r.gpa)),
        r.letterGrade,
        r.passed ? 'Pass' : 'Fail',
      ]);
      const ws = XLSX.utils.aoa_to_sheet([
        [institute.name],
        [appliedMeta.title],
        [appliedMeta.subtitle],
        [],
        headers,
        ...body,
      ]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Merit List');
      XLSX.writeFile(wb, `${appliedMeta.slug}.xlsx`);
      setToast({ type: 'success', text: 'Merit list Excel downloaded.' });
    } catch {
      setToast({ type: 'error', text: 'Could not generate Excel file.' });
    } finally {
      setExportingExcel(false);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={toast} onClose={() => setToast(null)} />

      {/* Top underline tab bar */}
      <div className="flex flex-wrap items-center border-b border-[#b9ddd5] mb-2">
        {MERIT_TABS.map((tab) => {
          const isActive = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabChange(tab.id)}
              className={`h-[42px] px-[10px] -mb-px text-[14px] whitespace-nowrap transition-colors cursor-pointer ${
                isActive
                  ? 'border-b-2 border-[#84cc16] font-bold text-[#12343a]'
                  : 'border-b-2 border-transparent font-medium text-[#527a7d] hover:text-[#12343a]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Filter Card */}
      <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px]">
        <FloatingSectionCard badge={tabMeta.badge}>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px] gap-y-[12px] items-end">
            <TealSelect
              label="Academic Year"
              required
              value={academicYear}
              placeholder="Select academic year"
              options={yearOptions}
              clearable
              onChange={(val) => {
                setAcademicYear(val);
                setExamId('');
                setClassName('');
                setSectionKey('');
                setShift('');
                setGroup('');
              }}
            />

            <TealSelect
              label="Department"
              required
              value={department}
              placeholder="Select department"
              options={deptOptions}
              clearable
              onChange={(val) => {
                setDepartment(val);
                setExamId('');
                setClassName('');
                setSectionKey('');
                setShift('');
                setGroup('');
              }}
            />

            {(activeTab === 'class' ||
              activeTab === 'group' ||
              activeTab === 'shift_group' ||
              activeTab === 'gender' ||
              activeTab === 'religion') && (
              <TealSelect
                label="Class"
                required
                value={className}
                placeholder="Select class"
                options={classOptions}
                disabled={!department}
                clearable
                onChange={(val) => {
                  setClassName(val);
                  if (activeTab === 'shift_group') {
                    setShift('');
                    setGroup('');
                  } else if (activeTab === 'group') {
                    setGroup('');
                  }
                }}
              />
            )}

            {activeTab === 'section' && (
              <TealSelect
                label="Class-Shift-Section"
                required
                value={sectionKey}
                placeholder="Select class-shift-section"
                options={sectionOptions}
                disabled={!department}
                clearable
                onChange={setSectionKey}
              />
            )}

            {(activeTab === 'shift' || activeTab === 'shift_group') && (
              <TealSelect
                label="Shift"
                required
                value={shift}
                placeholder="Select shift"
                options={shiftOptions}
                disabled={!department || (activeTab === 'shift_group' && !className)}
                clearable
                onChange={(val) => {
                  setShift(val);
                  if (activeTab === 'shift_group') setGroup('');
                }}
              />
            )}

            {(activeTab === 'group' || activeTab === 'shift_group') && (
              <TealSelect
                label="Group"
                required
                value={group}
                placeholder="Select group"
                options={groupOptions}
                disabled={!department || !className || (activeTab === 'shift_group' && !shift)}
                clearable
                onChange={setGroup}
              />
            )}

            {activeTab === 'gender' && (
              <TealSelect
                label="Gender"
                required
                value={gender}
                placeholder="Select gender"
                options={GENDER_OPTIONS}
                disabled={!className}
                clearable
                onChange={setGender}
              />
            )}

            {activeTab === 'religion' && (
              <TealSelect
                label="Religion"
                required
                value={religion}
                placeholder="Select religion"
                options={RELIGION_OPTIONS}
                disabled={!className}
                clearable
                onChange={setReligion}
              />
            )}

            <TealSelect
              label="Semester exam"
              required
              value={examId}
              placeholder="Select exam"
              options={examOptions}
              disabled={!academicYear || !department}
              clearable
              onChange={setExamId}
            />

            <button
              type="button"
              disabled={!canSearch || loading}
              onClick={handleSearch}
              className="w-full h-[45px] rounded-[8px] text-white text-[14px] font-semibold flex items-center justify-center gap-2 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <SearchGlassIcon />}
              <span>Search</span>
            </button>
          </div>
        </FloatingSectionCard>
      </div>

      {/* Results Card */}
      {searched && (
        <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] mt-[8px]">
          <div className="text-[13px] text-[#12343a] font-medium mb-2">
            Total records: {filteredRows.length}
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full mb-2">
            <button
              type="button"
              disabled={filteredRows.length === 0 || exportingPdf}
              onClick={handleDownloadPdf}
              className="flex-1 min-w-[160px] h-[42px] px-4 rounded-[8px] text-white text-[14px] font-semibold flex items-center justify-center gap-2 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
            >
              {exportingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <PdfFileIcon />}
              <span>Download PDF</span>
            </button>

            <button
              type="button"
              disabled={filteredRows.length === 0 || exportingExcel}
              onClick={handleDownloadExcel}
              className="flex-1 min-w-[160px] h-[42px] px-4 rounded-[8px] text-white text-[14px] font-semibold flex items-center justify-center gap-2 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #22a06b 0%, #146c43 100%)' }}
            >
              {exportingExcel ? <Loader2 className="w-4 h-4 animate-spin" /> : <ExcelFileIcon />}
              <span>Download Excel</span>
            </button>
          </div>

          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search"
            className="h-[38px] w-full rounded-[8px] border border-[#b9ddd5] bg-white px-[10.5px] my-1 text-[14px] text-[#12343a] placeholder:text-[#86aaa6] outline-none focus:border-[#5dcbbb]"
          />

          <div className="rounded-[16px] border border-[#98d9cc]/90 bg-white overflow-hidden mt-2">
            {loading ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-[#0f8f7f]">
                <Loader2 className="w-6 h-6 animate-spin" />
                <span className="text-[13px] font-medium">Loading merit list...</span>
              </div>
            ) : filteredRows.length === 0 ? (
              <TealEmptyBox
                title="No merit records found"
                subtitle="Make sure results are processed for the selected exam and filters."
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse min-w-[960px]">
                    <thead>
                      <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[110px]">
                          MERIT POSITION
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[110px]">
                          STUDENT ID
                        </th>
                        <th className="py-3 px-3 text-left text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] min-w-[160px]">
                          STUDENT NAME
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[75px]">
                          ROLL NO.
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] min-w-[140px]">
                          CLASS-SHIFT-SECTION
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[95px]">
                          GROUP
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[100px]">
                          TOTAL MARKS
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[75px]">
                          GPA
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[100px]">
                          LETTER GRADE
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[90px]">
                          RESULT
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedRows.map((row, idx) => (
                        <tr
                          key={row.key}
                          className={`border-b border-[#c5ebe2] last:border-b-0 ${
                            idx % 2 === 1 ? 'bg-[#e1f5f0]/60' : 'bg-white'
                          }`}
                        >
                          <td className="py-2.5 px-2.5 text-center text-[13px] font-bold text-[#075a54] tabular-nums">
                            {row.meritPosition}
                          </td>
                          <td className="py-2.5 px-2.5 text-center text-[13px] text-[#12343a] tabular-nums">
                            {row.studentCode}
                          </td>
                          <td className="py-2.5 px-3 text-left text-[13px] font-semibold text-[#12343a]">
                            {row.name}
                          </td>
                          <td className="py-2.5 px-2.5 text-center text-[13px] text-[#12343a] tabular-nums">
                            {row.roll}
                          </td>
                          <td className="py-2.5 px-2.5 text-center text-[13px] text-[#12343a]">
                            {row.classShiftSection}
                          </td>
                          <td className="py-2.5 px-2.5 text-center text-[13px] text-[#12343a]">
                            {row.group}
                          </td>
                          <td className="py-2.5 px-2.5 text-center text-[13px] text-[#12343a] tabular-nums">
                            {formatTwoDecimals(row.totalObtained)}
                          </td>
                          <td className="py-2.5 px-2.5 text-center text-[13px] font-semibold text-[#12343a] tabular-nums">
                            {formatTwoDecimals(row.gpa)}
                          </td>
                          <td className="py-2.5 px-2.5 text-center text-[13px] font-semibold text-[#12343a]">
                            {row.letterGrade}
                          </td>
                          <td
                            className={`py-2.5 px-2.5 text-center text-[13px] font-bold ${
                              row.passed ? 'text-[#16a34a]' : 'text-[#dc2626]'
                            }`}
                          >
                            {row.passed ? 'Pass' : 'Fail'}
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
      )}
    </div>
  );
};

/* =====================================================================
 * 2. RESULT INFO PAGE (sem-rep-result-info)
 * ===================================================================== */

interface ResultInfoDisplayRow {
  key: string;
  studentCode: string;
  name: string;
  roll: string;
  group: string;
  totalObtained: number;
  gpa: number;
  letterGrade: string;
  passed: boolean;
  meritPosition: number;
  failedCount: number;
  failedSubjectNames: string;
}

export const SemResultInfoPage: React.FC<SemReportDetailsPageProps> = ({
  institute,
  masterConfig,
  mappingsConfig,
  examSetup,
  students,
}) => {
  const yearOptions = useMemo(() => buildYearOptions(masterConfig), [masterConfig]);
  const deptOptions = useMemo(() => buildDeptOptions(masterConfig, mappingsConfig), [masterConfig, mappingsConfig]);

  const [academicYear, setAcademicYear] = useState(masterConfig.activeYear || yearOptions[0]?.value || '');
  const [department, setDepartment] = useState('');
  const [sectionKey, setSectionKey] = useState('');
  const [examId, setExamId] = useState('');

  const [loading, setLoading] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [searched, setSearched] = useState(false);
  const [rows, setRows] = useState<ResultInfoDisplayRow[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [rowsPerPage, setRowsPerPage] = useState(15);
  const [currentPage, setCurrentPage] = useState(1);
  const [appliedMeta, setAppliedMeta] = useState<{ title: string; subtitle: string; slug: string } | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const sectionCombos = useMemo(
    () => buildSectionCombos(mappingsConfig, students, department, academicYear),
    [mappingsConfig, students, department, academicYear]
  );

  const sectionOptions = useMemo<TealSelectOption[]>(
    () => sectionCombos.map((c) => ({ value: c.value, label: c.label })),
    [sectionCombos]
  );

  const examOptions = useMemo<TealSelectOption[]>(
    () =>
      buildSemesterExams(examSetup.exams || [], academicYear, department).map((e) => ({
        value: e.id,
        label: formatExamLabel(e.title),
      })),
    [examSetup.exams, academicYear, department]
  );

  const canSearch = Boolean(academicYear && department && sectionKey && examId);

  const handleSearch = async () => {
    if (!canSearch) return;
    setLoading(true);
    setToast(null);
    setSearched(true);
    setCurrentPage(1);
    setSearchQuery('');

    try {
      const combo = sectionCombos.find((c) => c.value === sectionKey);
      if (!combo) {
        setRows([]);
        setToast({ type: 'error', text: 'Selected class-shift-section was not found.' });
        return;
      }

      const doc = await getExamResult(
        institute.id,
        makeResultId(examId, combo.className, combo.shift, combo.section)
      );
      if (!doc || !doc.rows || doc.rows.length === 0) {
        setRows([]);
        setToast({ type: 'error', text: 'No processed results found for this section and exam.' });
        return;
      }

      const studentLookup = buildStudentLookup(students);
      const formatted: ResultInfoDisplayRow[] = doc.rows.map((r, idx) => {
        const st =
          studentLookup.byId.get(r.studentId) ||
          (r.studentCode ? studentLookup.byCode.get(r.studentCode.trim()) : undefined);
        const failedList = getFailedSubjectsForRow(r, doc.subjectColumns || [], false);
        return {
          key: `${doc.resultId}__${r.studentId || r.studentCode || idx}`,
          studentCode: r.studentCode || r.studentId,
          name: r.name,
          roll: r.roll,
          group: (r.group || st?.group || 'Common').trim(),
          totalObtained: Number(r.totalObtained || 0),
          gpa: Number(r.gpa || 0),
          letterGrade: r.letterGrade || '-',
          passed: Boolean(r.passed),
          meritPosition: Number(r.meritPosition || 0),
          failedCount: failedList.length,
          failedSubjectNames: failedList.length > 0 ? failedList.map((f) => f.subjectName).join(', ') : '-',
        };
      });

      formatted.sort((a, b) => {
        if (a.passed !== b.passed) return a.passed ? -1 : 1;
        if (a.passed) {
          if (a.meritPosition > 0 && b.meritPosition > 0 && a.meritPosition !== b.meritPosition) {
            return a.meritPosition - b.meritPosition;
          }
          if (b.gpa !== a.gpa) return b.gpa - a.gpa;
          if (b.totalObtained !== a.totalObtained) return b.totalObtained - a.totalObtained;
          return compareRoll(a.roll, b.roll);
        }
        if (a.failedCount !== b.failedCount) return a.failedCount - b.failedCount;
        if (b.totalObtained !== a.totalObtained) return b.totalObtained - a.totalObtained;
        return compareRoll(a.roll, b.roll);
      });

      const examLabel = examOptions.find((e) => e.value === examId)?.label || 'Exam';
      setRows(formatted);
      setAppliedMeta({
        title: 'Result summary',
        subtitle: `Year: ${academicYear}  |  Dept: ${department}  |  ${combo.label}  |  Exam: ${examLabel}`,
        slug: safeFileSlug(`result_summary_${combo.label}_${examLabel}`),
      });
    } catch (err) {
      setRows([]);
      setToast({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load result info.',
      });
    } finally {
      setLoading(false);
    }
  };

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.studentCode.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.roll.toLowerCase().includes(q) ||
        r.group.toLowerCase().includes(q) ||
        r.letterGrade.toLowerCase().includes(q) ||
        (r.passed ? 'pass' : 'fail').includes(q) ||
        r.failedSubjectNames.toLowerCase().includes(q)
    );
  }, [rows, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(
    () => filteredRows.slice((safePage - 1) * rowsPerPage, safePage * rowsPerPage),
    [filteredRows, safePage, rowsPerPage]
  );

  const handleDownloadPdf = async () => {
    if (filteredRows.length === 0 || !appliedMeta) return;
    setExportingPdf(true);
    try {
      const tableRowsHtml = filteredRows
        .map(
          (r, i) => `
          <tr style="background:${i % 2 === 1 ? '#e8f6f2' : '#ffffff'};">
            <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;">${escapeHtml(r.studentCode)}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 7px;text-align:left;font-weight:600;">${escapeHtml(r.name)}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;">${escapeHtml(r.roll)}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;">${escapeHtml(r.group)}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;">${escapeHtml(formatTwoDecimals(r.totalObtained))}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;font-weight:600;">${escapeHtml(formatTwoDecimals(r.gpa))}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;font-weight:600;">${escapeHtml(r.letterGrade)}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;font-weight:700;color:${r.passed ? '#16a34a' : '#dc2626'};">${r.passed ? 'Pass' : 'Fail'}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;">${r.failedCount}</td>
            <td style="border:1px solid #b9ddd5;padding:6px 7px;text-align:left;font-size:10px;">${escapeHtml(r.failedSubjectNames)}</td>
          </tr>`
        )
        .join('');

      const passCount = filteredRows.filter((r) => r.passed).length;
      const failCount = filteredRows.length - passCount;

      const html = `
        <div style="padding:18px 20px;background:#ffffff;color:#12343a;">
          ${buildPdfHeaderHtml(
            institute,
            appliedMeta.title,
            `${appliedMeta.subtitle}  |  Total: ${filteredRows.length}  |  Pass: ${passCount}  |  Fail: ${failCount}`
          )}
          <table style="width:100%;border-collapse:collapse;font-size:10.5px;">
            <thead>
              <tr style="background:#075a54;color:#ffffff;">
                <th style="border:1px solid #075a54;padding:7px 5px;">Student ID</th>
                <th style="border:1px solid #075a54;padding:7px 7px;text-align:left;">Student Name</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">Roll No.</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">Group</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">Total Marks</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">GPA</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">Letter Grade</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">Result</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">Failed Subjects</th>
                <th style="border:1px solid #075a54;padding:7px 7px;text-align:left;">Failed Subject Names</th>
              </tr>
            </thead>
            <tbody>${tableRowsHtml}</tbody>
          </table>
        </div>
      `;

      await exportPagesToPdf([html], `${appliedMeta.slug}.pdf`, 'landscape');
      setToast({ type: 'success', text: 'Result summary PDF downloaded.' });
    } catch {
      setToast({ type: 'error', text: 'Could not generate PDF. Please try again.' });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={toast} onClose={() => setToast(null)} />

      {/* Filter Card */}
      <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px]">
        <FloatingSectionCard badge="Result summary">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px] gap-y-[12px] items-end">
            <TealSelect
              label="Academic Year"
              required
              value={academicYear}
              placeholder="Select academic year"
              options={yearOptions}
              clearable
              onChange={(val) => {
                setAcademicYear(val);
                setSectionKey('');
                setExamId('');
              }}
            />

            <TealSelect
              label="Department"
              required
              value={department}
              placeholder="Select department"
              options={deptOptions}
              clearable
              onChange={(val) => {
                setDepartment(val);
                setSectionKey('');
                setExamId('');
              }}
            />

            <TealSelect
              label="Class-Shift-Section"
              required
              value={sectionKey}
              placeholder="Select class-shift-section"
              options={sectionOptions}
              disabled={!department}
              clearable
              onChange={setSectionKey}
            />

            <TealSelect
              label="Semester exam"
              required
              value={examId}
              placeholder="Select exam"
              options={examOptions}
              disabled={!academicYear || !department}
              clearable
              onChange={setExamId}
            />

            <button
              type="button"
              disabled={!canSearch || loading}
              onClick={handleSearch}
              className="w-full h-[45px] rounded-[8px] text-white text-[14px] font-semibold flex items-center justify-center gap-2 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <SearchGlassIcon />}
              <span>Search</span>
            </button>
          </div>
        </FloatingSectionCard>
      </div>

      {/* Results Card */}
      {searched && (
        <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] mt-[8px]">
          <div className="text-[13px] text-[#12343a] mb-2">Total records: {filteredRows.length}</div>

          <button
            type="button"
            disabled={filteredRows.length === 0 || exportingPdf}
            onClick={handleDownloadPdf}
            className="w-full h-[42px] px-4 rounded-[8px] text-white text-[14px] font-semibold flex items-center justify-center gap-2 mb-2 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
          >
            {exportingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <PdfFileIcon />}
            <span>Result summary PDF</span>
          </button>

          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search"
            className="h-[38px] w-full rounded-[8px] border border-[#b9ddd5] bg-white px-[10.5px] my-1 text-[14px] text-[#12343a] placeholder:text-[#86aaa6] outline-none focus:border-[#5dcbbb]"
          />

          <div className="rounded-[16px] border border-[#98d9cc]/90 bg-white overflow-hidden mt-2">
            {loading ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-[#0f8f7f]">
                <Loader2 className="w-6 h-6 animate-spin" />
                <span className="text-[13px] font-medium">Loading result summary...</span>
              </div>
            ) : filteredRows.length === 0 ? (
              <TealEmptyBox
                title="No results found"
                subtitle="Please run Result Process for the selected class-shift-section and exam."
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse min-w-[1060px]">
                    <thead>
                      <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[110px]">
                          STUDENT ID
                        </th>
                        <th className="py-3 px-3 text-left text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[170px]">
                          STUDENT NAME
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[70px]">
                          ROLL NO.
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[90px]">
                          GROUP
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[90px]">
                          TOTAL MARKS
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[70px]">
                          GPA
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[90px]">
                          LETTER GRADE
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[100px]">
                          RESULT
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[100px]">
                          FAILED SUBJECTS
                        </th>
                        <th className="py-3 px-3 text-left text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] min-w-[200px]">
                          FAILED SUBJECT NAMES
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedRows.map((row, idx) => (
                        <tr
                          key={row.key}
                          className={`border-b border-[#c5ebe2] last:border-b-0 ${
                            idx % 2 === 1 ? 'bg-[#e1f5f0]/60' : 'bg-white'
                          }`}
                        >
                          <td className="py-2.5 px-2.5 text-center text-[13px] text-[#12343a] tabular-nums">
                            {row.studentCode}
                          </td>
                          <td className="py-2.5 px-3 text-left text-[13px] font-medium text-[#12343a]">
                            {row.name}
                          </td>
                          <td className="py-2.5 px-2.5 text-center text-[13px] text-[#12343a] tabular-nums">
                            {row.roll}
                          </td>
                          <td className="py-2.5 px-2.5 text-center text-[13px] text-[#12343a]">
                            {row.group}
                          </td>
                          <td className="py-2.5 px-2.5 text-center text-[13px] text-[#12343a] tabular-nums">
                            {formatTwoDecimals(row.totalObtained)}
                          </td>
                          <td className="py-2.5 px-2.5 text-center text-[13px] font-semibold text-[#12343a] tabular-nums">
                            {formatTwoDecimals(row.gpa)}
                          </td>
                          <td className="py-2.5 px-2.5 text-center text-[13px] font-semibold text-[#12343a]">
                            {row.letterGrade}
                          </td>
                          <td
                            className={`py-2.5 px-2.5 text-center text-[13px] font-bold ${
                              row.passed ? 'text-[#16a34a]' : 'text-[#dc2626]'
                            }`}
                          >
                            {row.passed ? 'Pass' : 'Fail'}
                          </td>
                          <td className="py-2.5 px-2.5 text-center text-[13px] text-[#12343a] tabular-nums">
                            {row.failedCount}
                          </td>
                          <td className="py-2.5 px-3 text-left text-[12.5px] text-[#12343a]">
                            {row.failedSubjectNames}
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
      )}
    </div>
  );
};

/* =====================================================================
 * 3. FAIL LIST PAGE (sem-rep-fail-list)
 * ===================================================================== */

type FailTabId = 'class' | 'shift' | 'section' | 'group';

const FAIL_TABS: Array<{ id: FailTabId; label: string; badge: string }> = [
  { id: 'class', label: 'Class-wise', badge: 'Class-wise failed students' },
  { id: 'shift', label: 'Shift-wise', badge: 'Shift-wise failed students' },
  { id: 'section', label: 'Section-wise', badge: 'Section-wise failed students' },
  { id: 'group', label: 'Group-wise', badge: 'Group-wise failed students' },
];

interface RawFailCandidate {
  key: string;
  studentCode: string;
  name: string;
  roll: string;
  classShiftSection: string;
  group: string;
  totalObtained: number;
  row: ExamStudentTabulationRow;
  subjectColumns: ExamResultSubjectCol[];
}

interface FailDisplayRow {
  key: string;
  studentCode: string;
  name: string;
  roll: string;
  classShiftSection: string;
  group: string;
  totalObtained: number;
  failedCount: number;
  failedSubjects: FailedSubjectDetail[];
}

export const SemFailListPage: React.FC<SemReportDetailsPageProps> = ({
  institute,
  masterConfig,
  mappingsConfig,
  examSetup,
  students,
}) => {
  const yearOptions = useMemo(() => buildYearOptions(masterConfig), [masterConfig]);
  const deptOptions = useMemo(() => buildDeptOptions(masterConfig, mappingsConfig), [masterConfig, mappingsConfig]);

  const [activeTab, setActiveTab] = useState<FailTabId>('class');
  const [academicYear, setAcademicYear] = useState(masterConfig.activeYear || yearOptions[0]?.value || '');
  const [department, setDepartment] = useState('');
  const [className, setClassName] = useState('');
  const [shift, setShift] = useState('');
  const [sectionKey, setSectionKey] = useState('');
  const [group, setGroup] = useState('');
  const [examId, setExamId] = useState('');

  const [loading, setLoading] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingSelectedPdf, setExportingSelectedPdf] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [searched, setSearched] = useState(false);
  const [candidates, setCandidates] = useState<RawFailCandidate[]>([]);
  const [withoutFourth, setWithoutFourth] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [appliedMeta, setAppliedMeta] = useState<{ title: string; subtitle: string; slug: string } | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const tabMeta = FAIL_TABS.find((t) => t.id === activeTab) || FAIL_TABS[0];

  const sectionCombos = useMemo(
    () => buildSectionCombos(mappingsConfig, students, department, academicYear),
    [mappingsConfig, students, department, academicYear]
  );

  const classOptions = useMemo(() => buildUniqueClassOptions(sectionCombos), [sectionCombos]);
  const shiftOptions = useMemo(() => buildUniqueShiftOptions(sectionCombos), [sectionCombos]);
  const sectionOptions = useMemo<TealSelectOption[]>(
    () => sectionCombos.map((c) => ({ value: c.value, label: c.label })),
    [sectionCombos]
  );
  const groupOptions = useMemo(
    () => buildUniqueGroupOptions(sectionCombos, students, academicYear, department, className || undefined),
    [sectionCombos, students, academicYear, department, className]
  );
  const examOptions = useMemo<TealSelectOption[]>(
    () =>
      buildSemesterExams(examSetup.exams || [], academicYear, department).map((e) => ({
        value: e.id,
        label: formatExamLabel(e.title),
      })),
    [examSetup.exams, academicYear, department]
  );

  const canSearch = useMemo(() => {
    if (!academicYear || !department || !examId) return false;
    switch (activeTab) {
      case 'class':
        return Boolean(className);
      case 'shift':
        return Boolean(shift);
      case 'section':
        return Boolean(sectionKey);
      case 'group':
        return Boolean(className && group);
      default:
        return false;
    }
  }, [academicYear, department, examId, activeTab, className, shift, sectionKey, group]);

  const handleTabChange = (nextTab: FailTabId) => {
    if (nextTab === activeTab) return;
    setActiveTab(nextTab);
    setClassName('');
    setShift('');
    setSectionKey('');
    setGroup('');
    setSearched(false);
    setCandidates([]);
    setSelectedKeys(new Set());
    setSearchQuery('');
    setCurrentPage(1);
    setAppliedMeta(null);
    setToast(null);
  };

  const handleSearch = async () => {
    if (!canSearch) return;
    setLoading(true);
    setToast(null);
    setSearched(true);
    setSelectedKeys(new Set());
    setSearchQuery('');
    setCurrentPage(1);

    try {
      const targetCombos = sectionCombos.filter((c) => {
        if (activeTab === 'section') return c.value === sectionKey;
        if (activeTab === 'shift') return c.shift === shift;
        return c.className === className;
      });

      if (targetCombos.length === 0) {
        setCandidates([]);
        setToast({ type: 'error', text: 'No active class-shift-section matched your selection.' });
        return;
      }

      const docs = await loadResultsForCombos(institute.id, examId, targetCombos);
      if (docs.length === 0) {
        setCandidates([]);
        setToast({ type: 'error', text: 'No processed results found. Please run Result Process first.' });
        return;
      }

      const studentLookup = buildStudentLookup(students);
      const list: RawFailCandidate[] = [];

      for (const doc of docs) {
        for (let i = 0; i < (doc.rows || []).length; i += 1) {
          const r = doc.rows[i];
          const st =
            studentLookup.byId.get(r.studentId) ||
            (r.studentCode ? studentLookup.byCode.get(r.studentCode.trim()) : undefined);
          const grp = (r.group || st?.group || 'Common').trim();
          if (activeTab === 'group' && grp !== group) continue;

          // Include any row with at least one failed subject (or !r.passed)
          const anyFailed = getFailedSubjectsForRow(r, doc.subjectColumns || [], false);
          if (anyFailed.length === 0 && r.passed) continue;

          list.push({
            key: `${doc.resultId}__${r.studentId || r.studentCode || i}`,
            studentCode: r.studentCode || r.studentId,
            name: r.name,
            roll: r.roll,
            classShiftSection: `${doc.className} - ${doc.shift} - ${doc.section}`,
            group: grp,
            totalObtained: Number(r.totalObtained || 0),
            row: r,
            subjectColumns: doc.subjectColumns || [],
          });
        }
      }

      const examLabel = examOptions.find((e) => e.value === examId)?.label || 'Exam';
      const scopeParts: string[] = [`Year: ${academicYear}`, `Dept: ${department}`, `Exam: ${examLabel}`];
      if (activeTab === 'section') {
        const secLabel = sectionOptions.find((s) => s.value === sectionKey)?.label || '';
        if (secLabel) scopeParts.push(`Section: ${secLabel}`);
      } else if (activeTab === 'shift') {
        scopeParts.push(`Shift: ${shift}`);
      } else if (activeTab === 'group') {
        scopeParts.push(`Class: ${className}`, `Group: ${group}`);
      } else {
        scopeParts.push(`Class: ${className}`);
      }

      setCandidates(list);
      setAppliedMeta({
        title: tabMeta.badge,
        subtitle: scopeParts.join('  |  '),
        slug: safeFileSlug(`${tabMeta.badge}_${academicYear}_${examLabel}`),
      });
    } catch (err) {
      setCandidates([]);
      setToast({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load failed students list.',
      });
    } finally {
      setLoading(false);
    }
  };

  const failRows = useMemo<FailDisplayRow[]>(() => {
    const mapped: FailDisplayRow[] = [];
    for (const c of candidates) {
      const failedSubjects = getFailedSubjectsForRow(c.row, c.subjectColumns, withoutFourth);
      if (failedSubjects.length === 0) continue;
      mapped.push({
        key: c.key,
        studentCode: c.studentCode,
        name: c.name,
        roll: c.roll,
        classShiftSection: c.classShiftSection,
        group: c.group,
        totalObtained: c.totalObtained,
        failedCount: failedSubjects.length,
        failedSubjects,
      });
    }
    mapped.sort((a, b) => {
      if (a.failedCount !== b.failedCount) return a.failedCount - b.failedCount;
      if (b.totalObtained !== a.totalObtained) return b.totalObtained - a.totalObtained;
      return compareRoll(a.roll, b.roll);
    });
    return mapped;
  }, [candidates, withoutFourth]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return failRows;
    return failRows.filter(
      (r) =>
        r.studentCode.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.roll.toLowerCase().includes(q) ||
        r.classShiftSection.toLowerCase().includes(q) ||
        r.failedSubjects.some(
          (f) => f.subjectName.toLowerCase().includes(q) || f.subjectCode.toLowerCase().includes(q)
        )
    );
  }, [failRows, searchQuery]);

  const visibleKeySet = useMemo(() => new Set(failRows.map((r) => r.key)), [failRows]);
  const effectiveSelectedKeys = useMemo(() => {
    const next = new Set<string>();
    for (const k of selectedKeys) {
      if (visibleKeySet.has(k)) next.add(k);
    }
    return next;
  }, [selectedKeys, visibleKeySet]);

  const selectedCount = effectiveSelectedKeys.size;
  const allFilteredSelected =
    filteredRows.length > 0 && filteredRows.every((r) => effectiveSelectedKeys.has(r.key));

  const toggleSelectAllFiltered = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const r of filteredRows) next.delete(r.key);
      } else {
        for (const r of filteredRows) next.add(r.key);
      }
      return next;
    });
  };

  const toggleSelectOne = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(
    () => filteredRows.slice((safePage - 1) * rowsPerPage, safePage * rowsPerPage),
    [filteredRows, safePage, rowsPerPage]
  );

  const exportFailPdf = async (targetRows: FailDisplayRow[], suffix: string, isSelected: boolean) => {
    if (targetRows.length === 0 || !appliedMeta) return;
    if (isSelected) setExportingSelectedPdf(true);
    else setExportingPdf(true);

    try {
      const bodyHtml = targetRows
        .map((r, idx) => {
          const failedStack = r.failedSubjects
            .map(
              (f) =>
                `<div style="color:#dc2626;font-weight:700;font-size:10px;line-height:1.35;">${escapeHtml(f.subjectName)} (${escapeHtml(formatCompactMark(f.total))})</div>`
            )
            .join('');
          const marksStack = r.failedSubjects
            .map((f) => {
              const codePart = f.subjectCode ? ` (${escapeHtml(f.subjectCode)})` : '';
              return `<div style="font-size:10px;line-height:1.35;"><span style="color:#dc2626;font-weight:600;">${escapeHtml(f.subjectName)}</span>${codePart} — Total: <b>${escapeHtml(formatCompactMark(f.total))}</b> · ${escapeHtml(f.grade)} [${escapeHtml(formatBreakdownParts(f))}]</div>`;
            })
            .join('');
          return `
            <tr style="background:${idx % 2 === 1 ? '#e8f6f2' : '#ffffff'};vertical-align:top;">
              <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;">${escapeHtml(r.studentCode)}</td>
              <td style="border:1px solid #b9ddd5;padding:6px 6px;text-align:center;font-weight:600;">${escapeHtml(r.name)}</td>
              <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;">${escapeHtml(r.roll)}</td>
              <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;">${escapeHtml(r.classShiftSection)}</td>
              <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;">${escapeHtml(formatTwoDecimals(r.totalObtained))}</td>
              <td style="border:1px solid #b9ddd5;padding:6px 5px;text-align:center;font-weight:700;">${r.failedCount}</td>
              <td style="border:1px solid #b9ddd5;padding:6px 6px;text-align:left;">${failedStack}</td>
              <td style="border:1px solid #b9ddd5;padding:6px 6px;text-align:left;">${marksStack}</td>
            </tr>
          `;
        })
        .join('');

      const extraNote = withoutFourth ? '  |  Without 4th subject' : '';
      const html = `
        <div style="padding:18px 20px;background:#ffffff;color:#12343a;">
          ${buildPdfHeaderHtml(
            institute,
            appliedMeta.title,
            `${appliedMeta.subtitle}${extraNote}  |  Students: ${targetRows.length}`
          )}
          <table style="width:100%;border-collapse:collapse;font-size:10px;">
            <thead>
              <tr style="background:#075a54;color:#ffffff;">
                <th style="border:1px solid #075a54;padding:7px 5px;">Student ID</th>
                <th style="border:1px solid #075a54;padding:7px 6px;">Student Name</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">Roll No.</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">Class-Shift-Section</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">Total Marks</th>
                <th style="border:1px solid #075a54;padding:7px 5px;">Failed Subjects (Count)</th>
                <th style="border:1px solid #075a54;padding:7px 6px;text-align:left;">Failed Subjects</th>
                <th style="border:1px solid #075a54;padding:7px 6px;text-align:left;">Subject Marks</th>
              </tr>
            </thead>
            <tbody>${bodyHtml}</tbody>
          </table>
        </div>
      `;

      await exportPagesToPdf([html], `${appliedMeta.slug}${suffix}.pdf`, 'landscape');
      setToast({
        type: 'success',
        text: isSelected ? `Selected (${targetRows.length}) PDF downloaded.` : 'Fail list PDF downloaded.',
      });
    } catch {
      setToast({ type: 'error', text: 'Could not generate PDF. Please try again.' });
    } finally {
      if (isSelected) setExportingSelectedPdf(false);
      else setExportingPdf(false);
    }
  };

  const handleDownloadExcel = async () => {
    if (filteredRows.length === 0 || !appliedMeta) return;
    setExportingExcel(true);
    try {
      const XLSX = await import('xlsx');
      const headers = [
        'Student ID',
        'Student Name',
        'Roll No.',
        'Class-Shift-Section',
        'Total Marks',
        'Failed Subjects (Count)',
        'Failed Subjects',
        'Subject Marks',
      ];
      const body = filteredRows.map((r) => [
        r.studentCode,
        r.name,
        r.roll,
        r.classShiftSection,
        Number(formatTwoDecimals(r.totalObtained)),
        r.failedCount,
        r.failedSubjects.map((f) => `${f.subjectName} (${formatCompactMark(f.total)})`).join('; '),
        r.failedSubjects
          .map(
            (f) =>
              `${f.subjectName}${f.subjectCode ? ` (${f.subjectCode})` : ''} — Total: ${formatCompactMark(f.total)} · ${f.grade} [${formatBreakdownParts(f)}]`
          )
          .join('; '),
      ]);
      const ws = XLSX.utils.aoa_to_sheet([
        [institute.name],
        [appliedMeta.title],
        [`${appliedMeta.subtitle}${withoutFourth ? ' | Without 4th subject' : ''}`],
        [],
        headers,
        ...body,
      ]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Fail List');
      XLSX.writeFile(wb, `${appliedMeta.slug}${withoutFourth ? '_no_4th' : ''}.xlsx`);
      setToast({ type: 'success', text: 'Fail list Excel downloaded.' });
    } catch {
      setToast({ type: 'error', text: 'Could not generate Excel file.' });
    } finally {
      setExportingExcel(false);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={toast} onClose={() => setToast(null)} />

      {/* Top underline tab bar */}
      <div className="flex flex-wrap items-center border-b border-[#b9ddd5] mb-2">
        {FAIL_TABS.map((tab) => {
          const isActive = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabChange(tab.id)}
              className={`h-[42px] px-[10px] -mb-px text-[14px] whitespace-nowrap transition-colors cursor-pointer ${
                isActive
                  ? 'border-b-2 border-[#84cc16] font-bold text-[#12343a]'
                  : 'border-b-2 border-transparent font-medium text-[#527a7d] hover:text-[#12343a]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Filter Card */}
      <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px]">
        <FloatingSectionCard badge={tabMeta.badge}>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px] gap-y-[12px] items-end">
            <TealSelect
              label="Academic Year"
              required
              value={academicYear}
              placeholder="Select academic year"
              options={yearOptions}
              clearable
              onChange={(val) => {
                setAcademicYear(val);
                setExamId('');
                setClassName('');
                setShift('');
                setSectionKey('');
                setGroup('');
              }}
            />

            <TealSelect
              label="Department"
              required
              value={department}
              placeholder="Select department"
              options={deptOptions}
              clearable
              onChange={(val) => {
                setDepartment(val);
                setExamId('');
                setClassName('');
                setShift('');
                setSectionKey('');
                setGroup('');
              }}
            />

            {(activeTab === 'class' || activeTab === 'group') && (
              <TealSelect
                label="Class"
                required
                value={className}
                placeholder="Select class"
                options={classOptions}
                disabled={!department}
                clearable
                onChange={(val) => {
                  setClassName(val);
                  if (activeTab === 'group') setGroup('');
                }}
              />
            )}

            {activeTab === 'shift' && (
              <TealSelect
                label="Shift"
                required
                value={shift}
                placeholder="Select shift"
                options={shiftOptions}
                disabled={!department}
                clearable
                onChange={setShift}
              />
            )}

            {activeTab === 'section' && (
              <TealSelect
                label="Class-Shift-Section"
                required
                value={sectionKey}
                placeholder="Select class-shift-section"
                options={sectionOptions}
                disabled={!department}
                clearable
                onChange={setSectionKey}
              />
            )}

            {activeTab === 'group' && (
              <TealSelect
                label="Group"
                required
                value={group}
                placeholder="Select group"
                options={groupOptions}
                disabled={!department || !className}
                clearable
                onChange={setGroup}
              />
            )}

            <TealSelect
              label="Semester exam"
              required
              value={examId}
              placeholder="Select exam"
              options={examOptions}
              disabled={!academicYear || !department}
              clearable
              onChange={setExamId}
            />

            <button
              type="button"
              disabled={!canSearch || loading}
              onClick={handleSearch}
              className="w-full h-[45px] rounded-[8px] text-white text-[14px] font-semibold flex items-center justify-center gap-2 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <SearchGlassIcon />}
              <span>Search</span>
            </button>
          </div>
        </FloatingSectionCard>
      </div>

      {/* Results Card */}
      {searched && (
        <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] mt-[8px]">
          <div className="text-[15px] font-bold text-[#12343a] mb-2">
            Failed students list ({failRows.length} students)
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full mb-2">
            <label
              className="flex items-center gap-2 h-[42px] px-3 rounded-[8px] border border-[#b9ddd5] bg-white cursor-pointer select-none flex-1 min-w-[160px]"
            >
              <input
                type="checkbox"
                checked={withoutFourth}
                onChange={(e) => {
                  setWithoutFourth(e.target.checked);
                  setCurrentPage(1);
                }}
                className="sr-only"
              />
              <span
                className={`w-[18px] h-[18px] rounded-[5px] border flex items-center justify-center transition-colors shrink-0 ${
                  withoutFourth
                    ? 'bg-[#0f8f7f] border-[#0f8f7f]'
                    : 'bg-white border-[#b9ddd5]'
                }`}
              >
                {withoutFourth && <CheckMarkIcon />}
              </span>
              <span className="text-[13.5px] font-medium text-[#12343a] truncate">
                Without 4th subject
              </span>
            </label>

            <button
              type="button"
              disabled={filteredRows.length === 0 || exportingPdf}
              onClick={() => exportFailPdf(filteredRows, withoutFourth ? '_no_4th' : '', false)}
              className="flex-1 min-w-[160px] h-[42px] px-4 rounded-[8px] text-white text-[14px] font-semibold flex items-center justify-center gap-2 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
            >
              {exportingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <PdfFileIcon />}
              <span>Download PDF</span>
            </button>

            <button
              type="button"
              disabled={filteredRows.length === 0 || exportingExcel}
              onClick={handleDownloadExcel}
              className="flex-1 min-w-[160px] h-[42px] px-4 rounded-[8px] text-white text-[14px] font-semibold flex items-center justify-center gap-2 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #22a06b 0%, #146c43 100%)' }}
            >
              {exportingExcel ? <Loader2 className="w-4 h-4 animate-spin" /> : <ExcelFileIcon />}
              <span>Download Excel</span>
            </button>

            <button
              type="button"
              disabled={selectedCount === 0 || exportingSelectedPdf}
              onClick={() =>
                exportFailPdf(
                  failRows.filter((r) => effectiveSelectedKeys.has(r.key)),
                  '_selected',
                  true
                )
              }
              className="flex-1 min-w-[170px] h-[42px] px-4 rounded-[8px] text-white text-[14px] font-semibold flex items-center justify-center gap-2 transition-opacity disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
            >
              {exportingSelectedPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <DownloadTrayIcon />}
              <span>Download selected ({selectedCount})</span>
            </button>
          </div>

          <div className="text-[13px] text-[#12343a] mb-1">
            Selected: {selectedCount} of {failRows.length}
          </div>

          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search"
            className="h-[38px] w-full rounded-[8px] border border-[#b9ddd5] bg-white px-[10.5px] my-1 text-[14px] text-[#12343a] placeholder:text-[#86aaa6] outline-none focus:border-[#5dcbbb]"
          />

          <div className="rounded-[16px] border border-[#98d9cc]/90 bg-white overflow-hidden mt-2">
            {loading ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-[#0f8f7f]">
                <Loader2 className="w-6 h-6 animate-spin" />
                <span className="text-[13px] font-medium">Loading failed students...</span>
              </div>
            ) : filteredRows.length === 0 ? (
              <TealEmptyBox
                title="No failed students found"
                subtitle={
                  withoutFourth
                    ? 'No students failed after excluding 4th subject.'
                    : 'All students passed or results have not been processed yet.'
                }
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse min-w-[1140px]">
                    <thead>
                      <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                        <th className="py-3 px-2 text-center w-[44px]">
                          <button
                            type="button"
                            onClick={toggleSelectAllFiltered}
                            aria-label="Select all filtered rows"
                            className={`w-[18px] h-[18px] rounded-[5px] border inline-flex items-center justify-center cursor-pointer transition-colors ${
                              allFilteredSelected
                                ? 'bg-[#0f8f7f] border-[#5dcbbb]'
                                : 'bg-white/95 border-[#b9ddd5]'
                            }`}
                          >
                            {allFilteredSelected && <CheckMarkIcon />}
                          </button>
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[100px]">
                          STUDENT ID
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[130px]">
                          STUDENT NAME
                        </th>
                        <th className="py-3 px-2 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[70px]">
                          ROLL NO.
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[130px]">
                          CLASS-SHIFT-SECTION
                        </th>
                        <th className="py-3 px-2 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[80px]">
                          TOTAL MARKS
                        </th>
                        <th className="py-3 px-2.5 text-center text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[140px]">
                          FAILED SUBJECTS (COUNT)
                        </th>
                        <th className="py-3 px-3 text-left text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] w-[200px]">
                          FAILED SUBJECTS
                        </th>
                        <th className="py-3 px-3 text-left text-[11.5px] font-bold uppercase tracking-[0.6px] text-[#f0fbf8] min-w-[240px]">
                          SUBJECT MARKS
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedRows.map((row, idx) => {
                        const isChecked = effectiveSelectedKeys.has(row.key);
                        return (
                          <tr
                            key={row.key}
                            className={`border-b border-[#c5ebe2] last:border-b-0 align-top ${
                              idx % 2 === 1 ? 'bg-[#e1f5f0]/60' : 'bg-white'
                            }`}
                          >
                            <td className="py-2.5 px-2 text-center">
                              <button
                                type="button"
                                onClick={() => toggleSelectOne(row.key)}
                                aria-label={`Select ${row.name}`}
                                className={`w-[18px] h-[18px] rounded-[5px] border inline-flex items-center justify-center cursor-pointer transition-colors mt-0.5 ${
                                  isChecked
                                    ? 'bg-[#0f8f7f] border-[#0f8f7f]'
                                    : 'bg-white border-[#b9ddd5]'
                                }`}
                              >
                                {isChecked && <CheckMarkIcon />}
                              </button>
                            </td>
                            <td className="py-2.5 px-2.5 text-center text-[13px] text-[#12343a] tabular-nums">
                              {row.studentCode}
                            </td>
                            <td className="py-2.5 px-2.5 text-center text-[13px] font-semibold text-[#12343a]">
                              {row.name}
                            </td>
                            <td className="py-2.5 px-2 text-center text-[13px] text-[#12343a] tabular-nums">
                              {row.roll}
                            </td>
                            <td className="py-2.5 px-2.5 text-center text-[13px] text-[#12343a]">
                              {row.classShiftSection}
                            </td>
                            <td className="py-2.5 px-2 text-center text-[13px] text-[#12343a] tabular-nums">
                              {formatTwoDecimals(row.totalObtained)}
                            </td>
                            <td className="py-2.5 px-2.5 text-center text-[13px] font-bold text-[#12343a] tabular-nums">
                              {row.failedCount}
                            </td>
                            <td className="py-2.5 px-3 text-left">
                              <div className="flex flex-col gap-0.5">
                                {row.failedSubjects.map((sub) => (
                                  <div
                                    key={sub.subjectId}
                                    className="text-[12px] font-bold text-[#dc2626] leading-[1.4]"
                                  >
                                    {sub.subjectName} ({formatCompactMark(sub.total)})
                                  </div>
                                ))}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-left">
                              <div className="flex flex-col gap-0.5">
                                {row.failedSubjects.map((sub) => (
                                  <div
                                    key={sub.subjectId}
                                    className="text-[12px] text-[#12343a] leading-[1.45]"
                                  >
                                    <span className="text-[#dc2626] font-semibold">{sub.subjectName}</span>
                                    {sub.subjectCode ? ` (${sub.subjectCode})` : ''} — Total:{' '}
                                    <b>{formatCompactMark(sub.total)}</b> · {sub.grade} [
                                    {formatBreakdownParts(sub)}]
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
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
      )}
    </div>
  );
};
