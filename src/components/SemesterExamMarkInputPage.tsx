import React, { useMemo, useRef, useState } from 'react';
import { Check, LayoutGrid, Loader2, RotateCcw, Save, Table2, Trash2, X } from 'lucide-react';
import * as XLSX from 'xlsx';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import {
  applyExamRounding,
  calculateGradeAndPoint,
  computeMarkEntry,
  getExamMarkSheet,
  makeMarkSheetId,
  saveExamMarkSheet,
} from '../services/examService';
import { sanitizeNumericInput } from '../lib/numericInput';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  ExamGradeScaleRow,
  ExamMarkConfigItem,
  ExamMarkSheetDoc,
  ExamSetupPayload,
  ExamStudentMarkEntry,
  GradeRuleItem,
  Institute,
  SemMarkSettingItem,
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

export interface SemMarkInputPageProps {
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig: ClassMappingsPayload | null;
  subjectsConfig: SubjectsPayload;
  examSetup: ExamSetupPayload;
  students: StudentRecord[];
}

type ActiveTab = 'entry' | 'update';

interface ClassShiftSectionOption {
  value: string;
  label: string;
  className: string;
  shift: string;
  section: string;
  groups: string[];
}

interface ScaleComponentSpec {
  key: 'wr' | 'mcq' | 'pr';
  label: 'WR' | 'MCQ' | 'PR';
  max: number;
  pass: number;
  conversion: number;
}

interface ResolvedScaleConfig {
  fullMarks: number;
  passMarks: number;
  writtenMax: number;
  writtenPass: number;
  mcqMax: number;
  mcqPass: number;
  practicalMax: number;
  practicalPass: number;
  overallPassMarkPct: number;
  roundingMethod: 'round' | 'ceil' | 'floor' | 'none';
  roundingLabel: string;
  passMode: 'total' | 'component';
  components: ScaleComponentSpec[];
  activeRules: GradeRuleItem[];
  customGradeRows: ExamGradeScaleRow[] | null;
}

interface StudentMarkDraftRow {
  studentId: string;
  studentCode: string;
  roll: string;
  name: string;
  group: string;
  wr: string;
  mcq: string;
  pr: string;
  savedWr: string;
  savedMcq: string;
  savedPr: string;
  absent: boolean;
  savedAbsent: boolean;
}

type QuickFilterId = 'all' | 'pending' | 'entered' | 'absent' | 'passed' | 'failed' | 'edited';
type ViewMode = 'cards' | 'table';

interface MarkDraftEntry {
  wr: string;
  mcq: string;
  pr: string;
  absent: boolean;
}

interface StoredMarkDraft {
  savedAt: number;
  changes: Record<string, MarkDraftEntry>;
}

const DRAFT_TTL_MS = 12 * 60 * 60 * 1000;

function getDraftKey(instituteId: string, sheetId: string, tab: ActiveTab): string {
  return `ip_mark_draft_v1_${instituteId}_${sheetId}_${tab}`;
}

function isRowEdited(r: StudentMarkDraftRow): boolean {
  return (
    r.wr !== r.savedWr ||
    r.mcq !== r.savedMcq ||
    r.pr !== r.savedPr ||
    r.absent !== r.savedAbsent
  );
}

function isRowEntered(r: StudentMarkDraftRow): boolean {
  return r.absent || r.wr.trim() !== '' || r.mcq.trim() !== '' || r.pr.trim() !== '';
}

function buildDraftChanges(rows: StudentMarkDraftRow[]): Record<string, MarkDraftEntry> {
  const changes: Record<string, MarkDraftEntry> = {};
  for (const r of rows) {
    if (isRowEdited(r)) {
      changes[r.studentId] = { wr: r.wr, mcq: r.mcq, pr: r.pr, absent: r.absent };
    }
  }
  return changes;
}

function saveMarkDraft(key: string, rows: StudentMarkDraftRow[]): void {
  try {
    const changes = buildDraftChanges(rows);
    if (Object.keys(changes).length === 0) {
      window.localStorage.removeItem(key);
      return;
    }
    const payload: StoredMarkDraft = { savedAt: Date.now(), changes };
    window.localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or privacy mode errors
  }
}

function loadMarkDraft(key: string): StoredMarkDraft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredMarkDraft;
    if (!parsed || typeof parsed.savedAt !== 'number' || !parsed.changes) return null;
    if (Date.now() - parsed.savedAt > DRAFT_TTL_MS) {
      window.localStorage.removeItem(key);
      return null;
    }
    if (Object.keys(parsed.changes).length === 0) {
      window.localStorage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function clearMarkDraft(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

function formatRollBadge(roll: string): string {
  const trimmed = roll.trim();
  if (!trimmed) return '-';
  if (/^\d+$/.test(trimmed) && trimmed.length === 1) return `0${trimmed}`;
  return trimmed;
}

function formatDraftAge(savedAt: number): string {
  const diffMin = Math.max(0, Math.round((Date.now() - savedAt) / 60000));
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  return `${diffHr}h ago`;
}

const SEP = '||';

function formatNum2(n: number): string {
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

function formatGpaShort(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
}

function parseRoundingMethod(raw?: string): {
  mode: 'round' | 'ceil' | 'floor' | 'none';
  label: string;
} {
  const s = (raw || '').trim().toLowerCase();
  if (s === 'round' || s === 'nearest' || s === 'round off') {
    return { mode: 'round', label: 'Round' };
  }
  if (s === 'ceil' || s === 'ceiling' || s === 'round up') {
    return { mode: 'ceil', label: 'Ceil' };
  }
  if (s === 'floor' || s === 'round down') {
    return { mode: 'floor', label: 'Floor' };
  }
  return { mode: 'none', label: raw && raw.trim() ? raw.trim() : 'At Actual' };
}

function sanitizeMarkInput(raw: string): string {
  return sanitizeNumericInput(raw, { allowDecimal: true, allowNegative: false });
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeSubjectCode(subject: SubjectItem): string {
  const code = (subject.code || '').trim() || (subject.shortName || '').trim() || (subject.id || '').trim();
  return (code || 'SUB').slice(0, 32);
}

function safeSubjectType(subject: SubjectItem): ExamMarkSheetDoc['subjectType'] {
  const allowed: ExamMarkSheetDoc['subjectType'][] = [
    'Compulsory',
    'Group',
    'Optional (4th)',
    'Practical',
  ];
  return allowed.includes(subject.subjectType) ? subject.subjectType : 'Compulsory';
}

function getComponentMax(scale: ResolvedScaleConfig, key: 'wr' | 'mcq' | 'pr'): number {
  if (key === 'wr') return scale.writtenMax;
  if (key === 'mcq') return scale.mcqMax;
  return scale.practicalMax;
}

function getRowOverflowComponents(
  draft: StudentMarkDraftRow,
  scale: ResolvedScaleConfig
): Array<{ key: 'wr' | 'mcq' | 'pr'; label: string; value: number; max: number }> {
  if (draft.absent) return [];
  const over: Array<{ key: 'wr' | 'mcq' | 'pr'; label: string; value: number; max: number }> = [];
  for (const comp of scale.components) {
    const raw = comp.key === 'wr' ? draft.wr : comp.key === 'mcq' ? draft.mcq : draft.pr;
    if (raw.trim() === '') continue;
    const num = Number(raw);
    if (Number.isFinite(num) && num > comp.max) {
      over.push({ key: comp.key, label: comp.label, value: num, max: comp.max });
    }
  }
  return over;
}

function computeRowDisplay(
  draft: StudentMarkDraftRow,
  scale: ResolvedScaleConfig
): {
  hasInput: boolean;
  total: number;
  pct: number;
  gpa: number;
  grade: string;
  passed: boolean;
  remark: string;
  isFailed: boolean;
} {
  const hasAny =
    draft.absent ||
    draft.wr.trim() !== '' ||
    draft.mcq.trim() !== '' ||
    draft.pr.trim() !== '';

  if (draft.absent) {
    return {
      hasInput: true,
      total: 0,
      pct: 0,
      gpa: 0,
      grade: 'F',
      passed: false,
      remark: 'Absent',
      isFailed: true,
    };
  }

  if (!hasAny) {
    return {
      hasInput: false,
      total: 0,
      pct: 0,
      gpa: 0,
      grade: '-',
      passed: false,
      remark: '-',
      isFailed: false,
    };
  }

  const wrNum = draft.wr.trim() === '' ? 0 : Math.max(0, Number(draft.wr) || 0);
  const mcqNum = draft.mcq.trim() === '' ? 0 : Math.max(0, Number(draft.mcq) || 0);
  const prNum = draft.pr.trim() === '' ? 0 : Math.max(0, Number(draft.pr) || 0);

  const effWr = scale.writtenMax > 0 ? Math.min(wrNum, scale.writtenMax) : 0;
  const effMcq = scale.mcqMax > 0 ? Math.min(mcqNum, scale.mcqMax) : 0;
  const effPr = scale.practicalMax > 0 ? Math.min(prNum, scale.practicalMax) : 0;

  const full = Math.max(1, scale.fullMarks);
  const rawTotal = Math.min(full, effWr + effMcq + effPr);
  const total = applyExamRounding(rawTotal, scale.roundingMethod);
  const pct = Number(((total / full) * 100).toFixed(2));

  const individualFails: string[] = [];
  if (scale.passMode === 'component') {
    if (scale.writtenMax > 0 && effWr < scale.writtenPass) {
      individualFails.push(`WR (${effWr} < ${scale.writtenPass})`);
    }
    if (scale.mcqMax > 0 && effMcq < scale.mcqPass) {
      individualFails.push(`MCQ (${effMcq} < ${scale.mcqPass})`);
    }
    if (scale.practicalMax > 0 && effPr < scale.practicalPass) {
      individualFails.push(`PR (${effPr} < ${scale.practicalPass})`);
    }
  }

  const overallPassThreshold = scale.overallPassMarkPct;
  const failedOverall = pct < overallPassThreshold;

  const remarkParts: string[] = [];
  if (individualFails.length > 0) {
    remarkParts.push(`Failed Individual: ${individualFails.join(', ')}`);
  }
  if (failedOverall) {
    const scoreDisplay = Number.isInteger(total) ? String(total) : String(Number(total.toFixed(2)));
    const threshDisplay = Number.isInteger(overallPassThreshold)
      ? String(overallPassThreshold)
      : String(Number(overallPassThreshold.toFixed(2)));
    const overallLabel = `${full === 100 ? scoreDisplay : `${pct}%`} < ${threshDisplay}`;
    remarkParts.push(
      remarkParts.length > 0 ? `Overall: ${overallLabel}` : `Failed Overall: ${overallLabel}`
    );
  }

  const passed = individualFails.length === 0 && !failedOverall;
  if (!passed) {
    return {
      hasInput: true,
      total,
      pct,
      gpa: 0,
      grade: 'F',
      passed: false,
      remark: remarkParts.join(' | '),
      isFailed: true,
    };
  }

  let grade = 'D';
  let point = 1;
  if (scale.customGradeRows && scale.customGradeRows.length > 0) {
    const sortedCustom = [...scale.customGradeRows].sort(
      (a, b) => (Number(b.fromMark) || 0) - (Number(a.fromMark) || 0)
    );
    const matched = sortedCustom.find((r) => {
      const from = Number(r.fromMark) || 0;
      const to = Number(r.toMark) || 100;
      return pct >= from && pct <= to + 0.99;
    });
    if (matched) {
      grade = matched.grade || 'F';
      point = Number(matched.gradePoint) || 0;
      if (matched.passFail === 'Fail') {
        return {
          hasInput: true,
          total,
          pct,
          gpa: 0,
          grade: 'F',
          passed: false,
          remark: remarkParts.join(' | ') || '-',
          isFailed: true,
        };
      }
    } else {
      const fallback = calculateGradeAndPoint(pct, scale.activeRules);
      grade = fallback.grade;
      point = fallback.point;
    }
  } else {
    const res = calculateGradeAndPoint(pct, scale.activeRules);
    grade = res.grade;
    point = res.point;
  }

  return {
    hasInput: true,
    total,
    pct,
    gpa: point,
    grade,
    passed: point > 0,
    remark: '-',
    isFailed: point <= 0,
  };
}

const TealCheckbox: React.FC<{
  checked: boolean;
  onChange: () => void;
  ariaLabel: string;
}> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={onChange}
    className={`w-[16px] h-[16px] rounded-[5px] border-[1.5px] flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
      checked
        ? 'bg-[#0f8f7f] border-[#0f8f7f] text-white'
        : 'bg-white border-[#0f8f7f]/60 hover:border-[#0f8f7f]'
    }`}
  >
    {checked && <Check className="w-[11px] h-[11px]" strokeWidth={3.2} />}
  </button>
);

export const SemMarkInputPage: React.FC<SemMarkInputPageProps> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  subjectsConfig,
  examSetup,
  students,
}) => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('entry');
  const [academicYear, setAcademicYear] = useState<string>(
    masterConfig.activeYear || masterConfig.academicYears[0] || ''
  );
  const [department, setDepartment] = useState<string>('');
  const [cssKey, setCssKey] = useState<string>('');
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [examId, setExamId] = useState<string>('');
  const [subjectId, setSubjectId] = useState<string>('');

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const [entrySearched, setEntrySearched] = useState(false);
  const [entryRows, setEntryRows] = useState<StudentMarkDraftRow[]>([]);
  const [entrySelectedIds, setEntrySelectedIds] = useState<Set<string>>(new Set());
  const [entryKeyword, setEntryKeyword] = useState('');
  const [entryQuickFilter, setEntryQuickFilter] = useState<QuickFilterId>('all');
  const [entryPage, setEntryPage] = useState(1);
  const [entryRowsPerPage, setEntryRowsPerPage] = useState(50);

  const [updateSearched, setUpdateSearched] = useState(false);
  const [updateRows, setUpdateRows] = useState<StudentMarkDraftRow[]>([]);
  const [updateSelectedIds, setUpdateSelectedIds] = useState<Set<string>>(new Set());
  const [updateKeyword, setUpdateKeyword] = useState('');
  const [updateQuickFilter, setUpdateQuickFilter] = useState<QuickFilterId>('all');
  const [updatePage, setUpdatePage] = useState(1);
  const [updateRowsPerPage, setUpdateRowsPerPage] = useState(50);

  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    typeof window !== 'undefined' && window.innerWidth >= 1024 ? 'table' : 'cards'
  );
  const [pendingDraft, setPendingDraft] = useState<{
    tab: ActiveTab;
    key: string;
    count: number;
    savedAt: number;
    changes: Record<string, MarkDraftEntry>;
  } | null>(null);

  const [loadedSheet, setLoadedSheet] = useState<ExamMarkSheetDoc | null>(null);
  const [activeQueryContext, setActiveQueryContext] = useState<{
    academicYear: string;
    department: string;
    className: string;
    shift: string;
    section: string;
    groups: string[];
    examId: string;
    examTitle: string;
    subject: SubjectItem;
    scale: ResolvedScaleConfig;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  const showToast = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
  };

  const getCurrentDraftKey = (tab: ActiveTab): string | null => {
    if (!activeQueryContext) return null;
    const sheetId = makeMarkSheetId(
      activeQueryContext.examId,
      activeQueryContext.className,
      activeQueryContext.shift,
      activeQueryContext.section,
      activeQueryContext.subject.id
    );
    return getDraftKey(institute.id, sheetId, tab);
  };

  const resetSearchState = () => {
    setEntrySearched(false);
    setUpdateSearched(false);
    setEntryRows([]);
    setUpdateRows([]);
    setEntrySelectedIds(new Set());
    setUpdateSelectedIds(new Set());
    setEntryKeyword('');
    setUpdateKeyword('');
    setEntryQuickFilter('all');
    setUpdateQuickFilter('all');
    setEntryPage(1);
    setUpdatePage(1);
    setPendingDraft(null);
    setLoadedSheet(null);
    setActiveQueryContext(null);
  };

  // Options: Academic Year
  const yearOptions: TealSelectOption[] = useMemo(() => {
    const years = Array.from(
      new Set([
        ...(masterConfig.academicYears || []),
        ...(masterConfig.activeYear ? [masterConfig.activeYear] : []),
      ])
    ).filter(Boolean);
    return years.map((y) => ({ value: y, label: y }));
  }, [masterConfig]);

  // Options: Department
  const departmentOptions: TealSelectOption[] = useMemo(() => {
    const deps = (masterConfig.departments || []).filter(Boolean);
    return deps.map((d) => ({ value: d, label: d }));
  }, [masterConfig]);

  // Options: Class-Shift-Section sorted sequentially
  const cssOptions: ClassShiftSectionOption[] = useMemo(() => {
    const rows = (mappingsConfig?.rows || []).filter((r) => r.active !== false);
    const filtered = rows.filter((r) => {
      if (academicYear && r.academicYear && r.academicYear !== academicYear) return false;
      if (department && r.department && r.department !== department) return false;
      return true;
    });
    const list: ClassShiftSectionOption[] = [];
    const seen = new Set<string>();
    for (const r of filtered) {
      const secs = r.sections && r.sections.length > 0 ? r.sections : ['A'];
      for (const sec of secs) {
        const value = `${r.className}${SEP}${r.shift}${SEP}${sec}`;
        if (seen.has(value)) continue;
        seen.add(value);
        list.push({
          value,
          label: `${r.className} - ${r.shift} - ${sec}`,
          className: r.className,
          shift: r.shift,
          section: sec,
          groups: r.groups && r.groups.length > 0 ? r.groups : [],
        });
      }
    }
    return list.sort((a, b) => {
      const ra = getClassSortRank(a.className);
      const rb = getClassSortRank(b.className);
      if (ra !== rb) return ra - rb;
      return a.label.localeCompare(b.label);
    });
  }, [mappingsConfig, academicYear, department]);

  const selectedCss = useMemo(
    () => cssOptions.find((o) => o.value === cssKey) || null,
    [cssOptions, cssKey]
  );

  // Options: Group
  const groupOptions: TealSelectOption[] = useMemo(() => {
    if (selectedCss && selectedCss.groups.length > 0) {
      return selectedCss.groups.map((g) => ({ value: g, label: g }));
    }
    const base = (masterConfig.groups || []).filter(Boolean);
    const fallback = base.length > 0 ? base : ['General'];
    return fallback.map((g) => ({ value: g, label: g }));
  }, [selectedCss, masterConfig]);

  // Options: Semester Exam (exclude Class Test, strip duplicate year suffix)
  const semesterExamOptions: TealSelectOption[] = useMemo(() => {
    const exams = (examSetup.exams || []).filter((e) => {
      if (e.active === false) return false;
      if (e.examType === 'Class Test') return false;
      if (academicYear && e.academicYear && e.academicYear !== academicYear) return false;
      if (department && e.department && e.department !== department) return false;
      return true;
    });
    return exams.map((e) => ({
      value: e.id,
      label: stripDuplicateYearSuffix(e.title) || e.title,
    }));
  }, [examSetup.exams, academicYear, department]);

  // Options: Subject
  const subjectOptions: TealSelectOption[] = useMemo(() => {
    const allSubjects = (subjectsConfig.items || []).filter((s) => s.active !== false);
    const deptFiltered = department
      ? allSubjects.filter((s) => !s.department || s.department === department)
      : allSubjects;

    const classCfgRows = (subjectsConfig.configurations || []).filter(
      (c) =>
        c.active !== false &&
        (!academicYear || c.academicYear === academicYear) &&
        (!department || c.department === department) &&
        (!selectedCss || c.className === selectedCss.className)
    );

    if (selectedCss && classCfgRows.length > 0) {
      const serialMap = new Map(classCfgRows.map((c) => [c.subjectId, c.serial ?? 9999]));
      const cfgIds = new Set(classCfgRows.map((c) => c.subjectId));
      const matched = deptFiltered.filter((s) => cfgIds.has(s.id));
      const list = matched.length > 0 ? matched : deptFiltered;
      return [...list]
        .sort((a, b) => (serialMap.get(a.id) ?? 9999) - (serialMap.get(b.id) ?? 9999))
        .map((s) => ({
          value: s.id,
          label: s.name,
        }));
    }

    return deptFiltered.map((s) => ({ value: s.id, label: s.name }));
  }, [subjectsConfig, academicYear, department, selectedCss]);

  const resolveScaleConfig = (
    selYear: string,
    selDept: string,
    selClassName: string,
    selExamId: string,
    subject: SubjectItem
  ): ResolvedScaleConfig => {
    const markCfg: ExamMarkConfigItem | undefined = (examSetup.markConfigs || []).find(
      (m) => m.examId === selExamId && m.className === selClassName && m.subjectId === subject.id
    );
    const subCfg = (subjectsConfig.configurations || []).find(
      (c) =>
        c.active !== false &&
        c.academicYear === selYear &&
        c.department === selDept &&
        c.className === selClassName &&
        c.subjectId === subject.id
    );
    const semMarkSetting: SemMarkSettingItem | undefined = (
      examSetup.semMarkSettings || []
    ).find(
      (s) =>
        s.academicYear === selYear &&
        s.department === selDept &&
        s.className === selClassName &&
        s.examId === selExamId
    );
    const examCfg = examSetup.examConfigs?.[selExamId];
    const examTerm = examSetup.exams.find((e) => e.id === selExamId);

    const fullMarks = markCfg?.fullMarks || subCfg?.fullMarks || subject.fullMarks || 100;
    const passMarks =
      markCfg?.passMarks || subCfg?.passMarks || subject.passMarks || Math.ceil(fullMarks * 0.33);

    let writtenMax = markCfg?.writtenMax ?? 0;
    let mcqMax = markCfg?.mcqMax ?? 0;
    let practicalMax = markCfg?.practicalMax ?? 0;
    let writtenPass = markCfg?.writtenPass ?? 0;
    let mcqPass = markCfg?.mcqPass ?? 0;
    let practicalPass = markCfg?.practicalPass ?? 0;

    if (!markCfg) {
      if (subject.subjectType === 'Practical' && fullMarks === 100) {
        writtenMax = 50;
        writtenPass = 17;
        mcqMax = 25;
        mcqPass = 8;
        practicalMax = 25;
        practicalPass = 8;
      } else if (fullMarks === 100) {
        writtenMax = 70;
        writtenPass = 23;
        mcqMax = 30;
        mcqPass = 10;
        practicalMax = 0;
        practicalPass = 0;
      } else {
        writtenMax = fullMarks;
        writtenPass = passMarks;
        mcqMax = 0;
        mcqPass = 0;
        practicalMax = 0;
        practicalPass = 0;
      }
    } else {
      if (writtenMax > 0 && writtenPass <= 0) writtenPass = Math.round(writtenMax * 0.33);
      if (mcqMax > 0 && mcqPass <= 0) mcqPass = Math.round(mcqMax * 0.33);
      if (practicalMax > 0 && practicalPass <= 0) practicalPass = Math.round(practicalMax * 0.33);
    }

    const overallPassMarkPct =
      semMarkSetting && semMarkSetting.overallPassMarkPct
        ? Number(semMarkSetting.overallPassMarkPct) || 33
        : Math.round((passMarks / Math.max(1, fullMarks)) * 100);

    const { mode: roundingMode, label: roundingLabel } = parseRoundingMethod(
      semMarkSetting?.roundingMethod || examCfg?.roundingMode
    );

    const passRuleStr = (semMarkSetting?.overallPassRule || '').toLowerCase();
    const passMode: 'total' | 'component' =
      passRuleStr === 'total'
        ? 'total'
        : markCfg?.passMode || examCfg?.passMode || examTerm?.passMode || 'component';

    const components: ScaleComponentSpec[] = [];
    if (writtenMax > 0) {
      components.push({
        key: 'wr',
        label: 'WR',
        max: writtenMax,
        pass: writtenPass,
        conversion: fullMarks,
      });
    }
    if (mcqMax > 0) {
      components.push({
        key: 'mcq',
        label: 'MCQ',
        max: mcqMax,
        pass: mcqPass,
        conversion: fullMarks,
      });
    }
    if (practicalMax > 0) {
      components.push({
        key: 'pr',
        label: 'PR',
        max: practicalMax,
        pass: practicalPass,
        conversion: fullMarks,
      });
    }

    const matchedGradeSet = (examSetup.examGradeSets || []).find(
      (g) =>
        g.academicYear === selYear &&
        g.department === selDept &&
        g.className === selClassName &&
        g.rows &&
        g.rows.length > 0
    );

    return {
      fullMarks,
      passMarks,
      writtenMax,
      writtenPass,
      mcqMax,
      mcqPass,
      practicalMax,
      practicalPass,
      overallPassMarkPct,
      roundingMethod: roundingMode,
      roundingLabel,
      passMode,
      components,
      activeRules: examSetup.gradeRules || [],
      customGradeRows: matchedGradeSet ? matchedGradeSet.rows : null,
    };
  };

  const handleSearch = async () => {
    setFeedback(null);
    if (!academicYear) return showToast('error', 'Please select Academic Year.');
    if (!department) return showToast('error', 'Please select Department.');
    if (!selectedCss) return showToast('error', 'Please select Class-Shift-Section.');
    if (selectedGroups.length === 0) return showToast('error', 'Please select at least one Group.');
    if (!examId) return showToast('error', 'Please select Semester exam.');
    if (!subjectId) return showToast('error', 'Please select Subject.');

    const subject = subjectsConfig.items.find((s) => s.id === subjectId);
    const exam = examSetup.exams.find((e) => e.id === examId);
    if (!subject || !exam) return showToast('error', 'Selected exam or subject not found.');

    setLoading(true);
    try {
      const sheetId = makeMarkSheetId(
        exam.id,
        selectedCss.className,
        selectedCss.shift,
        selectedCss.section,
        subject.id
      );
      const sheet = await getExamMarkSheet(institute.id, sheetId);
      setLoadedSheet(sheet);

      const scale = resolveScaleConfig(
        academicYear,
        department,
        selectedCss.className,
        exam.id,
        subject
      );

      setActiveQueryContext({
        academicYear,
        department,
        className: selectedCss.className,
        shift: selectedCss.shift,
        section: selectedCss.section,
        groups: [...selectedGroups],
        examId: exam.id,
        examTitle: stripDuplicateYearSuffix(exam.title) || exam.title,
        subject,
        scale,
      });

      const groupSet = new Set(selectedGroups.map((g) => g.trim().toLowerCase()));
      const matchingStudents = students
        .filter((stu) => {
          if (stu.status !== 'active') return false;
          if (academicYear && stu.academicYear && stu.academicYear !== academicYear) return false;
          if (department && stu.department && stu.department !== department) return false;
          if (stu.className !== selectedCss.className) return false;
          if (stu.shift !== selectedCss.shift) return false;
          if (stu.section !== selectedCss.section) return false;
          const stuGroup = (stu.group || 'General').trim().toLowerCase();
          return groupSet.has(stuGroup) || groupSet.has('all');
        })
        .sort((a, b) => (Number(a.roll) || 999999) - (Number(b.roll) || 999999));

      const entries = sheet?.entries || {};
      const draftKey = getDraftKey(institute.id, sheetId, activeTab);
      const savedDraft = loadMarkDraft(draftKey);
      setPendingDraft(null);

      if (activeTab === 'entry') {
        const rows: StudentMarkDraftRow[] = matchingStudents.map((stu) => {
          const ex = entries[stu.id];
          const wrVal = ex ? (ex.absent ? '' : String(ex.written ?? '')) : '';
          const mcqVal = ex ? (ex.absent ? '' : String(ex.mcq ?? '')) : '';
          const prVal = ex ? (ex.absent ? '' : String(ex.practical ?? '')) : '';
          const absVal = Boolean(ex?.absent);
          return {
            studentId: stu.id,
            studentCode: stu.studentCode || stu.id,
            roll: stu.roll || '',
            name: stu.name,
            group: stu.group || 'General',
            wr: wrVal,
            mcq: mcqVal,
            pr: prVal,
            savedWr: wrVal,
            savedMcq: mcqVal,
            savedPr: prVal,
            absent: absVal,
            savedAbsent: absVal,
          };
        });
        setEntryRows(rows);
        setEntrySelectedIds(new Set(rows.map((r) => r.studentId)));
        setEntryQuickFilter('all');
        setEntryPage(1);
        setEntrySearched(true);
        if (savedDraft) {
          const matchingCount = rows.filter((r) => Boolean(savedDraft.changes[r.studentId])).length;
          if (matchingCount > 0) {
            setPendingDraft({
              tab: 'entry',
              key: draftKey,
              count: matchingCount,
              savedAt: savedDraft.savedAt,
              changes: savedDraft.changes,
            });
          } else {
            clearMarkDraft(draftKey);
          }
        }
        if (rows.length === 0) {
          showToast('error', 'No active students found for the selected filters.');
        }
      } else {
        const rowsWithSaved: StudentMarkDraftRow[] = matchingStudents
          .filter((stu) => Boolean(entries[stu.id]))
          .map((stu) => {
            const ex = entries[stu.id]!;
            const wrVal = ex.absent ? '0' : String(ex.written ?? 0);
            const mcqVal = ex.absent ? '0' : String(ex.mcq ?? 0);
            const prVal = ex.absent ? '0' : String(ex.practical ?? 0);
            const absVal = Boolean(ex.absent);
            return {
              studentId: stu.id,
              studentCode: stu.studentCode || stu.id,
              roll: stu.roll || '',
              name: stu.name,
              group: stu.group || 'General',
              wr: wrVal,
              mcq: mcqVal,
              pr: prVal,
              savedWr: wrVal,
              savedMcq: mcqVal,
              savedPr: prVal,
              absent: absVal,
              savedAbsent: absVal,
            };
          });
        setUpdateRows(rowsWithSaved);
        setUpdateSelectedIds(new Set(rowsWithSaved.map((r) => r.studentId)));
        setUpdateQuickFilter('all');
        setUpdatePage(1);
        setUpdateSearched(true);
        if (savedDraft) {
          const matchingCount = rowsWithSaved.filter((r) =>
            Boolean(savedDraft.changes[r.studentId])
          ).length;
          if (matchingCount > 0) {
            setPendingDraft({
              tab: 'update',
              key: draftKey,
              count: matchingCount,
              savedAt: savedDraft.savedAt,
              changes: savedDraft.changes,
            });
          } else {
            clearMarkDraft(draftKey);
          }
        }
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load mark sheet.');
    } finally {
      setLoading(false);
    }
  };

  const handleRestoreDraft = () => {
    if (!pendingDraft) return;
    const { tab, changes } = pendingDraft;
    const applyChanges = (prev: StudentMarkDraftRow[]) =>
      prev.map((r) => {
        const ch = changes[r.studentId];
        if (!ch) return r;
        return { ...r, wr: ch.wr, mcq: ch.mcq, pr: ch.pr, absent: ch.absent };
      });
    if (tab === 'entry') {
      setEntryRows(applyChanges);
    } else {
      setUpdateRows(applyChanges);
    }
    showToast('success', `Restored unsaved draft for ${pendingDraft.count} student(s).`);
    setPendingDraft(null);
  };

  const handleDiscardDraft = () => {
    if (!pendingDraft) return;
    clearMarkDraft(pendingDraft.key);
    setPendingDraft(null);
  };

  const activeScaleForStats = activeQueryContext?.scale || null;

  const computeStats = (rows: StudentMarkDraftRow[]) => {
    let entered = 0;
    let absent = 0;
    let pass = 0;
    let fail = 0;
    let edited = 0;
    for (const r of rows) {
      if (isRowEdited(r)) edited += 1;
      if (r.absent) {
        absent += 1;
        entered += 1;
        fail += 1;
        continue;
      }
      if (isRowEntered(r)) {
        entered += 1;
        if (activeScaleForStats) {
          const disp = computeRowDisplay(r, activeScaleForStats);
          if (disp.passed) pass += 1;
          else fail += 1;
        }
      }
    }
    return {
      total: rows.length,
      entered,
      pending: Math.max(0, rows.length - entered),
      absent,
      pass,
      fail,
      edited,
    };
  };

  const entryStats = useMemo(() => computeStats(entryRows), [entryRows, activeScaleForStats]);
  const updateStats = useMemo(() => computeStats(updateRows), [updateRows, activeScaleForStats]);

  const matchesQuickFilter = (r: StudentMarkDraftRow, filter: QuickFilterId): boolean => {
    if (filter === 'all') return true;
    if (filter === 'pending') return !isRowEntered(r);
    if (filter === 'entered') return isRowEntered(r);
    if (filter === 'absent') return r.absent;
    if (filter === 'edited') return isRowEdited(r);
    if (filter === 'passed') {
      if (!activeScaleForStats) return false;
      const disp = computeRowDisplay(r, activeScaleForStats);
      return disp.hasInput && disp.passed;
    }
    if (filter === 'failed') {
      if (!activeScaleForStats) return false;
      const disp = computeRowDisplay(r, activeScaleForStats);
      return disp.hasInput && disp.isFailed;
    }
    return true;
  };

  // Filtered + paginated lists
  const filteredEntryRows = useMemo(() => {
    const kw = entryKeyword.trim().toLowerCase();
    return entryRows.filter((r) => {
      if (!matchesQuickFilter(r, entryQuickFilter)) return false;
      if (!kw) return true;
      return (
        r.name.toLowerCase().includes(kw) ||
        r.studentCode.toLowerCase().includes(kw) ||
        r.roll.toLowerCase().includes(kw) ||
        r.group.toLowerCase().includes(kw)
      );
    });
  }, [entryRows, entryKeyword, entryQuickFilter, activeScaleForStats]);

  const paginatedEntryRows = useMemo(() => {
    const start = (entryPage - 1) * entryRowsPerPage;
    return filteredEntryRows.slice(start, start + entryRowsPerPage);
  }, [filteredEntryRows, entryPage, entryRowsPerPage]);

  const filteredUpdateRows = useMemo(() => {
    const kw = updateKeyword.trim().toLowerCase();
    return updateRows.filter((r) => {
      if (!matchesQuickFilter(r, updateQuickFilter)) return false;
      if (!kw) return true;
      return (
        r.name.toLowerCase().includes(kw) ||
        r.studentCode.toLowerCase().includes(kw) ||
        r.roll.toLowerCase().includes(kw) ||
        r.group.toLowerCase().includes(kw)
      );
    });
  }, [updateRows, updateKeyword, updateQuickFilter, activeScaleForStats]);

  const paginatedUpdateRows = useMemo(() => {
    const start = (updatePage - 1) * updateRowsPerPage;
    return filteredUpdateRows.slice(start, start + updateRowsPerPage);
  }, [filteredUpdateRows, updatePage, updateRowsPerPage]);

  const allEntryChecked =
    filteredEntryRows.length > 0 &&
    filteredEntryRows.every((r) => entrySelectedIds.has(r.studentId));
  const allUpdateChecked =
    filteredUpdateRows.length > 0 &&
    filteredUpdateRows.every((r) => updateSelectedIds.has(r.studentId));

  const toggleAllEntry = () => {
    if (allEntryChecked) {
      setEntrySelectedIds(new Set());
    } else {
      setEntrySelectedIds(new Set(filteredEntryRows.map((r) => r.studentId)));
    }
  };

  const toggleAllUpdate = () => {
    if (allUpdateChecked) {
      setUpdateSelectedIds(new Set());
    } else {
      setUpdateSelectedIds(new Set(filteredUpdateRows.map((r) => r.studentId)));
    }
  };

  const updateRowField = (
    tab: ActiveTab,
    studentId: string,
    field: 'wr' | 'mcq' | 'pr',
    value: string
  ) => {
    const clean = sanitizeMarkInput(value);
    const updater = (prev: StudentMarkDraftRow[]) => {
      const next = prev.map((r) =>
        r.studentId === studentId ? { ...r, [field]: clean, absent: false } : r
      );
      const dk = getCurrentDraftKey(tab);
      if (dk) saveMarkDraft(dk, next);
      return next;
    };
    if (tab === 'entry') setEntryRows(updater);
    else setUpdateRows(updater);
  };

  const toggleRowAbsent = (tab: ActiveTab, studentId: string) => {
    const updater = (prev: StudentMarkDraftRow[]) => {
      const next = prev.map((r) =>
        r.studentId === studentId ? { ...r, absent: !r.absent } : r
      );
      const dk = getCurrentDraftKey(tab);
      if (dk) saveMarkDraft(dk, next);
      return next;
    };
    if (tab === 'entry') setEntryRows(updater);
    else setUpdateRows(updater);
  };

  const setInputRef = (
    tab: ActiveTab,
    studentId: string,
    compKey: 'wr' | 'mcq' | 'pr',
    el: HTMLInputElement | null
  ) => {
    const k = `${tab}:${studentId}:${compKey}`;
    if (el) inputRefs.current.set(k, el);
    else inputRefs.current.delete(k);
  };

  const handleMarkKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    tab: ActiveTab,
    visibleRows: StudentMarkDraftRow[],
    studentId: string,
    compKey: 'wr' | 'mcq' | 'pr'
  ) => {
    if (e.key !== 'Enter') return;
    const comps = activeQueryContext?.scale.components || [];
    if (comps.length === 0) return;
    e.preventDefault();

    const compIdx = comps.findIndex((c) => c.key === compKey);
    const rowIdx = visibleRows.findIndex((r) => r.studentId === studentId);
    if (rowIdx === -1) return;

    // Next component on same student
    if (compIdx >= 0 && compIdx < comps.length - 1) {
      const nextComp = comps[compIdx + 1];
      const nextEl = inputRefs.current.get(`${tab}:${studentId}:${nextComp.key}`);
      if (nextEl && !nextEl.disabled) {
        nextEl.focus();
        nextEl.select();
        return;
      }
    }

    // First component of next non-absent student
    for (let i = rowIdx + 1; i < visibleRows.length; i += 1) {
      const nextRow = visibleRows[i];
      if (nextRow.absent) continue;
      const firstComp = comps[0];
      const nextEl = inputRefs.current.get(`${tab}:${nextRow.studentId}:${firstComp.key}`);
      if (nextEl && !nextEl.disabled) {
        nextEl.focus();
        nextEl.select();
        return;
      }
    }
  };

  const buildEntryPayload = (
    draft: StudentMarkDraftRow,
    scale: ResolvedScaleConfig
  ): ExamStudentMarkEntry => {
    const wrNum = draft.absent ? 0 : Math.max(0, Number(draft.wr) || 0);
    const mcqNum = draft.absent ? 0 : Math.max(0, Number(draft.mcq) || 0);
    const prNum = draft.absent ? 0 : Math.max(0, Number(draft.pr) || 0);

    const computed = computeMarkEntry(
      {
        written: wrNum,
        mcq: mcqNum,
        practical: prNum,
        absent: draft.absent,
        fullMarks: scale.fullMarks,
        passMarks: scale.passMarks,
        writtenMax: scale.writtenMax,
        mcqMax: scale.mcqMax,
        practicalMax: scale.practicalMax,
        writtenPass: scale.writtenPass,
        mcqPass: scale.mcqPass,
        practicalPass: scale.practicalPass,
        passMode: scale.passMode,
        roundingMode: scale.roundingMethod,
      },
      scale.activeRules
    );

    // Sync with display calculation (handles custom grade sets + overallPassMarkPct)
    const disp = computeRowDisplay(draft, scale);
    return {
      ...computed,
      total: disp.total,
      percentage: disp.pct,
      grade: disp.grade === '-' ? 'F' : disp.grade,
      gpa: disp.gpa,
      passed: disp.passed,
    };
  };

  const handleSaveMarks = async (mode: ActiveTab) => {
    if (!canEdit) return showToast('error', 'You do not have edit permission.');
    if (!activeQueryContext) return showToast('error', 'Search students first.');

    const sourceRows = mode === 'entry' ? entryRows : updateRows;
    const selected = mode === 'entry' ? entrySelectedIds : updateSelectedIds;

    const targetRows =
      mode === 'entry'
        ? sourceRows.filter(
            (r) =>
              selected.has(r.studentId) &&
              (r.absent || r.wr.trim() !== '' || r.mcq.trim() !== '' || r.pr.trim() !== '')
          )
        : sourceRows.filter((r) => selected.has(r.studentId));

    if (targetRows.length === 0) {
      return showToast(
        'error',
        mode === 'entry'
          ? 'Enter marks for at least one selected student before saving.'
          : 'Please select at least one student to update.'
      );
    }

    // Block saving if any selected student has a mark above the allowed max
    for (const row of targetRows) {
      const over = getRowOverflowComponents(row, activeQueryContext.scale);
      if (over.length > 0) {
        const first = over[0];
        return showToast(
          'error',
          `${row.name}: ${first.label} mark (${first.value}) cannot exceed max (${first.max}).`
        );
      }
    }

    setSaving(true);
    setFeedback(null);
    try {
      const ctx = activeQueryContext;
      const sheetId = makeMarkSheetId(
        ctx.examId,
        ctx.className,
        ctx.shift,
        ctx.section,
        ctx.subject.id
      );

      const mergedEntries: Record<string, ExamStudentMarkEntry> = {
        ...(loadedSheet?.entries || {}),
      };
      for (const row of targetRows) {
        mergedEntries[row.studentId] = buildEntryPayload(row, ctx.scale);
      }

      const savedDoc = await saveExamMarkSheet(institute.id, currentUid, {
        markSheetId: sheetId,
        instituteId: institute.id,
        examId: ctx.examId,
        academicYear: ctx.academicYear,
        department: ctx.department,
        className: ctx.className,
        shift: ctx.shift,
        section: ctx.section,
        subjectId: ctx.subject.id,
        subjectCode: safeSubjectCode(ctx.subject),
        subjectName: ctx.subject.name,
        subjectType: safeSubjectType(ctx.subject),
        fullMarks: ctx.scale.fullMarks,
        passMarks: ctx.scale.passMarks,
        writtenMax: ctx.scale.writtenMax,
        mcqMax: ctx.scale.mcqMax,
        practicalMax: ctx.scale.practicalMax,
        entries: mergedEntries,
      });

      setLoadedSheet(savedDoc);

      if (mode === 'entry') {
        const nextRows = entryRows.map((r) =>
          selected.has(r.studentId) &&
          (r.absent || r.wr.trim() !== '' || r.mcq.trim() !== '' || r.pr.trim() !== '')
            ? { ...r, savedWr: r.wr, savedMcq: r.mcq, savedPr: r.pr, savedAbsent: r.absent }
            : r
        );
        setEntryRows(nextRows);
        const dk = getDraftKey(institute.id, sheetId, 'entry');
        saveMarkDraft(dk, nextRows);
        setPendingDraft((prev) => (prev && prev.tab === 'entry' ? null : prev));
        showToast('success', `Saved marks for ${targetRows.length} student(s).`);
      } else {
        const nextRows = updateRows.map((r) =>
          selected.has(r.studentId)
            ? { ...r, savedWr: r.wr, savedMcq: r.mcq, savedPr: r.pr, savedAbsent: r.absent }
            : r
        );
        setUpdateRows(nextRows);
        const dk = getDraftKey(institute.id, sheetId, 'update');
        saveMarkDraft(dk, nextRows);
        setPendingDraft((prev) => (prev && prev.tab === 'update' ? null : prev));
        showToast('success', `Updated marks for ${targetRows.length} student(s).`);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to save marks.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!canEdit || !activeQueryContext) {
      setConfirmDeleteOpen(false);
      return;
    }
    const idsToRemove = Array.from(updateSelectedIds);
    if (idsToRemove.length === 0) {
      setConfirmDeleteOpen(false);
      return;
    }
    setDeleting(true);
    setFeedback(null);
    try {
      const ctx = activeQueryContext;
      const sheetId = makeMarkSheetId(
        ctx.examId,
        ctx.className,
        ctx.shift,
        ctx.section,
        ctx.subject.id
      );
      const nextEntries: Record<string, ExamStudentMarkEntry> = {
        ...(loadedSheet?.entries || {}),
      };
      for (const id of idsToRemove) {
        delete nextEntries[id];
      }

      const savedDoc = await saveExamMarkSheet(institute.id, currentUid, {
        markSheetId: sheetId,
        instituteId: institute.id,
        examId: ctx.examId,
        academicYear: ctx.academicYear,
        department: ctx.department,
        className: ctx.className,
        shift: ctx.shift,
        section: ctx.section,
        subjectId: ctx.subject.id,
        subjectCode: safeSubjectCode(ctx.subject),
        subjectName: ctx.subject.name,
        subjectType: safeSubjectType(ctx.subject),
        fullMarks: ctx.scale.fullMarks,
        passMarks: ctx.scale.passMarks,
        writtenMax: ctx.scale.writtenMax,
        mcqMax: ctx.scale.mcqMax,
        practicalMax: ctx.scale.practicalMax,
        entries: nextEntries,
      });

      setLoadedSheet(savedDoc);
      const removeSet = new Set(idsToRemove);
      const remaining = updateRows.filter((r) => !removeSet.has(r.studentId));
      setUpdateRows(remaining);
      const dk = getDraftKey(institute.id, sheetId, 'update');
      saveMarkDraft(dk, remaining);
      setUpdateSelectedIds(new Set());
      setConfirmDeleteOpen(false);
      showToast('success', `Deleted marks for ${idsToRemove.length} student(s).`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to delete marks.');
    } finally {
      setDeleting(false);
    }
  };

  // Excel: Sample download (Tab 1)
  const handleDownloadSampleExcel = () => {
    if (!activeQueryContext || entryRows.length === 0) return;
    const { scale, subject, className, section, examTitle } = activeQueryContext;
    const data = entryRows.map((r) => {
      const row: Record<string, string | number> = {
        'Student ID': r.studentCode,
        'Student Name': r.name,
        Group: r.group,
        Roll: r.roll,
      };
      if (scale.writtenMax > 0) row.WR = r.wr === '' ? '' : Number(r.wr);
      if (scale.mcqMax > 0) row.MCQ = r.mcq === '' ? '' : Number(r.mcq);
      if (scale.practicalMax > 0) row.PR = r.pr === '' ? '' : Number(r.pr);
      row.Absent = r.absent ? 'Yes' : '';
      return row;
    });
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Marks');
    XLSX.writeFile(
      wb,
      `Sample_${examTitle}_${className}_${section}_${subject.name}.xlsx`.replace(/\s+/g, '_')
    );
  };

  // Excel: Upload filled (Tab 1)
  const handleUploadExcel = async (file: File) => {
    if (!activeQueryContext || entryRows.length === 0) return;
    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      if (!firstSheet) return showToast('error', 'Excel file has no sheets.');
      const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, {
        defval: '',
      });

      const byCode = new Map<string, Record<string, unknown>>();
      const byRoll = new Map<string, Record<string, unknown>>();
      for (const jr of jsonRows) {
        const code = String(
          jr['Student ID'] ?? jr['StudentID'] ?? jr['student_id'] ?? jr['ID'] ?? ''
        )
          .trim()
          .toLowerCase();
        const roll = String(jr['Roll'] ?? jr['Roll no.'] ?? jr['roll'] ?? '').trim();
        if (code) byCode.set(code, jr);
        if (roll) byRoll.set(roll, jr);
      }

      let matchedCount = 0;
      const updated = entryRows.map((r) => {
        const match =
          byCode.get(r.studentCode.trim().toLowerCase()) ||
          byCode.get(r.studentId.trim().toLowerCase()) ||
          (r.roll ? byRoll.get(r.roll.trim()) : undefined);
        if (!match) return r;
        matchedCount += 1;
        const absRaw = String(match['Absent'] ?? match['absent'] ?? '').trim().toLowerCase();
        const isAbsent = absRaw === 'yes' || absRaw === 'true' || absRaw === '1' || absRaw === 'ab';
        const nextWr =
          match['WR'] !== undefined && match['WR'] !== ''
            ? sanitizeMarkInput(String(match['WR']))
            : r.wr;
        const nextMcq =
          match['MCQ'] !== undefined && match['MCQ'] !== ''
            ? sanitizeMarkInput(String(match['MCQ']))
            : r.mcq;
        const nextPr =
          match['PR'] !== undefined && match['PR'] !== ''
            ? sanitizeMarkInput(String(match['PR']))
            : r.pr;
        return {
          ...r,
          wr: isAbsent ? '' : nextWr,
          mcq: isAbsent ? '' : nextMcq,
          pr: isAbsent ? '' : nextPr,
          absent: isAbsent,
        };
      });

      setEntryRows(updated);
      const dk = getCurrentDraftKey('entry');
      if (dk) saveMarkDraft(dk, updated);
      setEntrySelectedIds(new Set(updated.map((r) => r.studentId)));
      showToast(
        matchedCount > 0 ? 'success' : 'error',
        matchedCount > 0
          ? `Imported marks for ${matchedCount} student(s). Review and click Save.`
          : 'No matching Student ID or Roll found in uploaded Excel.'
      );
    } catch {
      showToast('error', 'Failed to read Excel file. Please use the sample format.');
    }
  };

  // Excel: Download marks (Tab 2)
  const handleDownloadMarksExcel = () => {
    if (!activeQueryContext || filteredUpdateRows.length === 0) return;
    const { scale, subject, className, section, examTitle } = activeQueryContext;
    const data = filteredUpdateRows.map((r) => {
      const disp = computeRowDisplay(r, scale);
      const row: Record<string, string | number> = {
        'Student ID': r.studentCode,
        'Student Name': r.name,
        Group: r.group,
        'Roll no.': r.roll,
      };
      if (scale.writtenMax > 0) row.WR = r.absent ? 0 : Number(r.wr) || 0;
      if (scale.mcqMax > 0) row.MCQ = r.absent ? 0 : Number(r.mcq) || 0;
      if (scale.practicalMax > 0) row.PR = r.absent ? 0 : Number(r.pr) || 0;
      row['Total mark'] = Number(disp.total.toFixed(2));
      row['Grade point'] = disp.gpa;
      row.Grade = disp.grade;
      row.Remark = disp.remark;
      return row;
    });
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Marks');
    XLSX.writeFile(
      wb,
      `Marks_${examTitle}_${className}_${section}_${subject.name}.xlsx`.replace(/\s+/g, '_')
    );
  };

  // PDF: Bangla-safe download via html2canvas-pro + jsPDF (Tab 2)
  const handleDownloadMarksPdf = async () => {
    if (!activeQueryContext || filteredUpdateRows.length === 0) return;
    setExportingPdf(true);
    let holder: HTMLDivElement | null = null;
    try {
      const { scale, subject, className, shift, section, examTitle, academicYear: yr } =
        activeQueryContext;

      holder = document.createElement('div');
      holder.style.position = 'fixed';
      holder.style.left = '-10000px';
      holder.style.top = '0';
      holder.style.width = '1060px';
      holder.style.padding = '24px';
      holder.style.background = '#ffffff';
      holder.style.fontFamily =
        "'Hind Siliguri', 'Noto Sans Bengali', 'Inter', system-ui, sans-serif";
      holder.style.color = '#12343a';

      const compHeaders = scale.components
        .map(
          (c) =>
            `<th style="border:1px solid #98d9cc;padding:7px 8px;text-align:center;">${escapeHtml(c.label)}<br/><span style="font-weight:400;font-size:10px;">(${escapeHtml(c.max)}/${escapeHtml(c.pass)})</span></th>`
        )
        .join('');

      const rowsHtml = filteredUpdateRows
        .map((r) => {
          const disp = computeRowDisplay(r, scale);
          const compCells = scale.components
            .map((c) => {
              const val = c.key === 'wr' ? r.wr : c.key === 'mcq' ? r.mcq : r.pr;
              return `<td style="border:1px solid #d7ece6;padding:6px 8px;text-align:center;">${
                r.absent ? 'AB' : escapeHtml(val || '0')
              }</td>`;
            })
            .join('');
          return `<tr>
            <td style="border:1px solid #d7ece6;padding:6px 8px;text-align:center;">${escapeHtml(r.roll)}</td>
            <td style="border:1px solid #d7ece6;padding:6px 8px;">${escapeHtml(r.studentCode)}</td>
            <td style="border:1px solid #d7ece6;padding:6px 8px;font-weight:600;">${escapeHtml(r.name)}</td>
            <td style="border:1px solid #d7ece6;padding:6px 8px;">${escapeHtml(r.group)}</td>
            ${compCells}
            <td style="border:1px solid #d7ece6;padding:6px 8px;text-align:center;font-weight:700;">${escapeHtml(formatNum2(disp.total))}</td>
            <td style="border:1px solid #d7ece6;padding:6px 8px;text-align:center;">${escapeHtml(formatGpaShort(disp.gpa))}</td>
            <td style="border:1px solid #d7ece6;padding:6px 8px;text-align:center;font-weight:700;">${escapeHtml(disp.grade)}</td>
            <td style="border:1px solid #d7ece6;padding:6px 8px;font-size:11px;color:${
              disp.isFailed ? '#b91c1c' : '#12343a'
            };">${escapeHtml(disp.remark)}</td>
          </tr>`;
        })
        .join('');

      holder.innerHTML = `
        <div style="text-align:center;margin-bottom:14px;">
          <div style="font-size:20px;font-weight:700;color:#03312f;">${escapeHtml(institute.name)}</div>
          <div style="font-size:13px;font-weight:600;color:#0f8f7f;margin-top:2px;">${escapeHtml(examTitle)} — ${escapeHtml(yr)} | Subject: ${escapeHtml(subject.name)}</div>
          <div style="font-size:12px;color:#475569;margin-top:2px;">Class: ${escapeHtml(className)} - ${escapeHtml(shift)} - ${escapeHtml(section)} | Overall Pass: ${escapeHtml(formatNum2(scale.overallPassMarkPct))}% | Rounding: ${escapeHtml(scale.roundingLabel)}</div>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:12px;">
          <thead>
            <tr style="background:#075a54;color:#ffffff;">
              <th style="border:1px solid #98d9cc;padding:7px 8px;">Roll</th>
              <th style="border:1px solid #98d9cc;padding:7px 8px;text-align:left;">Student ID</th>
              <th style="border:1px solid #98d9cc;padding:7px 8px;text-align:left;">Student Name</th>
              <th style="border:1px solid #98d9cc;padding:7px 8px;text-align:left;">Group</th>
              ${compHeaders}
              <th style="border:1px solid #98d9cc;padding:7px 8px;">Total</th>
              <th style="border:1px solid #98d9cc;padding:7px 8px;">GP</th>
              <th style="border:1px solid #98d9cc;padding:7px 8px;">Grade</th>
              <th style="border:1px solid #98d9cc;padding:7px 8px;text-align:left;">Remark</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      `;
      document.body.appendChild(holder);

      if (document.fonts && 'ready' in document.fonts) {
        await document.fonts.ready;
      }

      const canvas = await html2canvas(holder, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });

      const pdf = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 24;
      const contentW = pageW - margin * 2;
      const usableH = pageH - margin * 2;
      const imgH = (canvas.height * contentW) / canvas.width;

      if (imgH <= usableH) {
        pdf.addImage(canvas.toDataURL('image/png'), 'PNG', margin, margin, contentW, imgH);
      } else {
        const pxPerPt = canvas.width / contentW;
        const pageSlicePx = Math.floor(usableH * pxPerPt);
        let offsetY = 0;
        let pageIndex = 0;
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
          if (pageIndex > 0) pdf.addPage();
          const renderH = (sliceH * contentW) / sliceCanvas.width;
          pdf.addImage(sliceCanvas.toDataURL('image/png'), 'PNG', margin, margin, contentW, renderH);
          offsetY += sliceH;
          pageIndex += 1;
        }
      }

      pdf.save(
        `Marks_${examTitle}_${className}_${section}_${subject.name}.pdf`.replace(/\s+/g, '_')
      );
    } catch {
      showToast('error', 'Failed to generate PDF.');
    } finally {
      if (holder && holder.parentNode) holder.parentNode.removeChild(holder);
      setExportingPdf(false);
    }
  };

  const activeScale = activeQueryContext?.scale || null;

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={feedback} onClose={() => setFeedback(null)} />

      {/* Top Underline Tab Bar */}
      <div className="border-b border-[#b9ddd5] flex items-center gap-1 overflow-x-auto bg-[#eef8f5]">
        {(
          [
            { id: 'entry', label: 'Mark entry' },
            { id: 'update', label: 'Mark update' },
          ] as Array<{ id: ActiveTab; label: string }>
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                if (tab.id !== activeTab) {
                  setActiveTab(tab.id);
                  setFeedback(null);
                  resetSearchState();
                }
              }}
              className={`px-4 py-2 text-sm font-semibold whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                isActive
                  ? 'border-[#0f8f7f] text-[#0f8f7f]'
                  : 'border-transparent text-[#64748b] hover:text-[#0f8f7f]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Shared Filter Card */}
      <div className="mt-[10px]">
        <FloatingSectionCard badge={activeTab === 'entry' ? 'Mark entry' : 'Mark update'}>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px] gap-y-[14px]">
            <TealSelect
              label="Academic Year"
              required
              value={academicYear}
              placeholder="Select academic year"
              options={yearOptions}
              onChange={(val) => {
                setAcademicYear(val);
                setCssKey('');
                setSelectedGroups([]);
                setExamId('');
                setSubjectId('');
                resetSearchState();
              }}
            />

            <TealSelect
              label="Department"
              required
              value={department}
              placeholder="Select department"
              options={departmentOptions}
              onChange={(val) => {
                setDepartment(val);
                setCssKey('');
                setSelectedGroups([]);
                setExamId('');
                setSubjectId('');
                resetSearchState();
              }}
            />

            <TealSelect
              label="Class-Shift-Section"
              required
              value={cssKey}
              placeholder="Select class-shift-section"
              options={cssOptions.map((o) => ({ value: o.value, label: o.label }))}
              onChange={(val) => {
                setCssKey(val);
                const found = cssOptions.find((o) => o.value === val);
                if (found && found.groups.length > 0) {
                  setSelectedGroups([...found.groups]);
                } else {
                  setSelectedGroups([]);
                }
                setSubjectId('');
                resetSearchState();
              }}
            />

            <TealMultiChipSelect
              label="Group"
              required
              placeholder="Select group(s)"
              options={groupOptions}
              values={selectedGroups}
              onChange={(next) => {
                setSelectedGroups(next);
                resetSearchState();
              }}
            />

            <TealSelect
              label="Semester exam"
              required
              value={examId}
              placeholder="Select exam"
              options={semesterExamOptions}
              onChange={(val) => {
                setExamId(val);
                resetSearchState();
              }}
            />

            <TealSelect
              label="Subject"
              required
              value={subjectId}
              placeholder="Select subject"
              options={subjectOptions}
              onChange={(val) => {
                setSubjectId(val);
                resetSearchState();
              }}
            />
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleSearch}
            style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
            className="mt-[14px] w-full min-h-[43px] rounded-[8px] text-white font-semibold text-[14px] flex items-center justify-center gap-2 hover:brightness-105 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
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
            )}
            <span>Search</span>
          </button>
        </FloatingSectionCard>
      </div>

      {/* TAB 1: Mark entry */}
      {activeTab === 'entry' && (
        <div className="mt-[12px] space-y-3 pb-4">
          <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[16px]">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
              <button
                type="button"
                disabled={!entrySearched || entryRows.length === 0}
                onClick={handleDownloadSampleExcel}
                style={{ background: 'linear-gradient(135deg, #22a06b 0%, #146c43 100%)' }}
                className="w-full min-h-[42px] rounded-[8px] text-white font-semibold text-[13.5px] flex items-center justify-center gap-2 hover:brightness-105 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"
                    stroke="#ffffff"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M14 2V8H20"
                    stroke="#ffffff"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M8 13H16M8 17H16M12 10V20"
                    stroke="#ffffff"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>1. Download sample Excel</span>
              </button>

              <button
                type="button"
                disabled={!entrySearched || entryRows.length === 0 || !canEdit}
                onClick={() => fileInputRef.current?.click()}
                style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
                className="w-full min-h-[42px] rounded-[8px] text-white font-semibold text-[13.5px] flex items-center justify-center gap-2 hover:brightness-105 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <circle cx="12" cy="12" r="9" stroke="#ffffff" strokeWidth="1.9" />
                  <path
                    d="M12 8V16M8 12H16"
                    stroke="#ffffff"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                  />
                </svg>
                <span>2. Upload the filled Excel</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadExcel(file);
                  e.target.value = '';
                }}
              />
            </div>

            {/* Draft Recovery Banner */}
            {pendingDraft && pendingDraft.tab === 'entry' && (
              <div className="mb-3 rounded-[10px] border border-amber-300 bg-amber-50 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[12.5px] font-medium text-amber-900">
                  <RotateCcw className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    Unsaved draft found for <strong>{pendingDraft.count}</strong> student(s) (
                    {formatDraftAge(pendingDraft.savedAt)}).
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleRestoreDraft}
                    className="h-[30px] px-3 rounded-[7px] bg-amber-600 text-white text-[12px] font-semibold hover:bg-amber-700 cursor-pointer"
                  >
                    Restore Draft
                  </button>
                  <button
                    type="button"
                    onClick={handleDiscardDraft}
                    className="h-[30px] px-2.5 rounded-[7px] border border-amber-300 bg-white text-amber-900 text-[12px] font-semibold hover:bg-amber-100 cursor-pointer"
                  >
                    Discard
                  </button>
                </div>
              </div>
            )}

            {/* Live Progress Summary Strip */}
            {entrySearched && entryRows.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 mb-3">
                {[
                  { id: 'all' as QuickFilterId, label: 'Total', value: entryStats.total, cls: 'bg-slate-50 border-slate-200 text-slate-800' },
                  { id: 'entered' as QuickFilterId, label: 'Entered', value: entryStats.entered, cls: 'bg-teal-50 border-teal-200 text-teal-800' },
                  { id: 'pending' as QuickFilterId, label: 'Pending', value: entryStats.pending, cls: 'bg-amber-50 border-amber-200 text-amber-800' },
                  { id: 'absent' as QuickFilterId, label: 'Absent', value: entryStats.absent, cls: 'bg-rose-50 border-rose-200 text-rose-700' },
                  { id: 'passed' as QuickFilterId, label: 'Pass', value: entryStats.pass, cls: 'bg-emerald-50 border-emerald-200 text-emerald-800' },
                  { id: 'failed' as QuickFilterId, label: 'Fail', value: entryStats.fail, cls: 'bg-red-50 border-red-200 text-red-700' },
                ].map((stat) => (
                  <button
                    key={stat.label}
                    type="button"
                    onClick={() => {
                      setEntryQuickFilter(stat.id);
                      setEntryPage(1);
                    }}
                    className={`rounded-[9px] border px-2 py-1.5 text-center transition-all cursor-pointer hover:brightness-95 ${stat.cls}`}
                  >
                    <div className="text-[15px] font-extrabold leading-tight tabular-nums">
                      {stat.value}
                    </div>
                    <div className="text-[10.5px] font-semibold opacity-80 leading-tight mt-0.5">
                      {stat.label}
                    </div>
                  </button>
                ))}
              </div>
            )}

            {/* Quick Filter Chips + Search + View Toggle */}
            <div className="flex flex-col gap-2 mb-3">
              {entrySearched && entryRows.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {(
                      [
                        { id: 'all', label: 'All', count: entryStats.total },
                        { id: 'pending', label: 'Pending', count: entryStats.pending },
                        { id: 'entered', label: 'Entered', count: entryStats.entered },
                        { id: 'absent', label: 'Absent', count: entryStats.absent },
                        { id: 'failed', label: 'Failed', count: entryStats.fail },
                        { id: 'edited', label: 'Edited', count: entryStats.edited },
                      ] as { id: QuickFilterId; label: string; count: number }[]
                    ).map((chip) => {
                      const active = entryQuickFilter === chip.id;
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          onClick={() => {
                            setEntryQuickFilter(chip.id);
                            setEntryPage(1);
                          }}
                          className={`shrink-0 h-[30px] px-2.5 rounded-full border text-[11.5px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#0f8f7f] border-[#0f8f7f] text-white'
                              : 'bg-white border-[#cbd5e1] text-[#334155] hover:border-[#0f8f7f]'
                          }`}
                        >
                          <span>{chip.label}</span>
                          <span
                            className={`text-[10.5px] tabular-nums px-1.5 rounded-full ${
                              active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {chip.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="inline-flex rounded-[8px] border border-[#b9ddd5] bg-[#f8fafc] p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setViewMode('cards')}
                      title="Card view"
                      aria-label="Card view"
                      className={`h-[28px] w-[30px] rounded-[6px] flex items-center justify-center cursor-pointer transition-colors ${
                        viewMode === 'cards'
                          ? 'bg-[#0f8f7f] text-white'
                          : 'text-[#64748b] hover:text-[#12343a]'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('table')}
                      title="Table view"
                      aria-label="Table view"
                      className={`h-[28px] w-[30px] rounded-[6px] flex items-center justify-center cursor-pointer transition-colors ${
                        viewMode === 'table'
                          ? 'bg-[#0f8f7f] text-white'
                          : 'text-[#64748b] hover:text-[#12343a]'
                      }`}
                    >
                      <Table2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <input
                  type="text"
                  value={entryKeyword}
                  onChange={(e) => {
                    setEntryKeyword(e.target.value);
                    setEntryPage(1);
                  }}
                  placeholder="Search by name, ID, roll or group..."
                  className="flex-1 h-[40px] rounded-[8px] border border-[#b9ddd5] bg-white px-[10.5px] text-[13.5px] text-[#12343a] placeholder:text-[#86aaa6] outline-none focus:border-[#0f8f7f] focus:ring-2 focus:ring-[#0f8f7f]/15"
                />
                <span className="text-[12px] font-bold text-[#12343a] shrink-0 tabular-nums">
                  {filteredEntryRows.length} rows
                </span>
              </div>
            </div>

            <div className="border border-[#e2e8f0] rounded-[14px] overflow-hidden shadow-[0_2px_8px_rgba(0,0,0,0.03)] bg-white">
              {!entrySearched || filteredEntryRows.length === 0 || !activeScale ? (
                <TealEmptyBox title="No data found" subtitle="There are no records to display." />
              ) : (
                <>
                  {/* Select All Bar */}
                  <div className="bg-[#e1f5f0] border-b border-[#98d9cc] px-3 py-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <TealCheckbox
                        checked={allEntryChecked}
                        onChange={toggleAllEntry}
                        ariaLabel="Select all students"
                      />
                      <span className="text-[12.5px] font-bold text-[#12343a]">Select All</span>
                    </div>
                    <span className="text-[12px] font-semibold text-[#0e687f] tabular-nums">
                      Selected: {entrySelectedIds.size} / {entryRows.length}
                    </span>
                  </div>

                  {viewMode === 'table' ? (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[680px] border-collapse text-left">
                        <thead>
                          <tr className="bg-[#f0faf7] border-b border-[#b9ddd5] text-[11.5px] font-bold text-[#12343a]">
                            <th className="py-2 px-2.5 w-[38px]"></th>
                            <th className="py-2 px-2 w-[54px]">Roll</th>
                            <th className="py-2 px-2">Student</th>
                            {activeScale.components.map((comp) => (
                              <th key={comp.key} className="py-2 px-2 w-[96px] text-center">
                                {comp.label}{' '}
                                <span className="font-normal text-[#64748b]">({comp.max})</span>
                              </th>
                            ))}
                            <th className="py-2 px-2 w-[84px] text-center">Status</th>
                            <th className="py-2 px-2 w-[66px] text-right">Total</th>
                            <th className="py-2 px-2 w-[50px] text-center">GP</th>
                            <th className="py-2 px-2 w-[56px] text-center">Grade</th>
                            <th className="py-2 px-2.5 min-w-[110px]">Remark</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#e2e8f0]">
                          {paginatedEntryRows.map((row) => {
                            const checked = entrySelectedIds.has(row.studentId);
                            const disp = computeRowDisplay(row, activeScale);
                            const edited = isRowEdited(row);
                            const savedOnSheet = Boolean(loadedSheet?.entries?.[row.studentId]);
                            return (
                              <tr
                                key={row.studentId}
                                className={`transition-colors ${
                                  row.absent
                                    ? 'bg-rose-50/40'
                                    : edited
                                      ? 'bg-amber-50/35'
                                      : 'hover:bg-[#f8fcfb]'
                                }`}
                              >
                                <td className="py-2 px-2.5">
                                  <TealCheckbox
                                    checked={checked}
                                    onChange={() => {
                                      setEntrySelectedIds((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(row.studentId)) next.delete(row.studentId);
                                        else next.add(row.studentId);
                                        return next;
                                      });
                                    }}
                                    ariaLabel={`Select ${row.name}`}
                                  />
                                </td>
                                <td className="py-2 px-2">
                                  <span className="inline-flex items-center justify-center min-w-[30px] h-[24px] px-1.5 rounded-[6px] bg-[#e1f5f0] text-[#0e687f] text-[12px] font-extrabold tabular-nums">
                                    {formatRollBadge(row.roll)}
                                  </span>
                                </td>
                                <td className="py-2 px-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-[13px] font-bold text-[#12343a] truncate max-w-[190px]">
                                      {row.name}
                                    </span>
                                    {edited ? (
                                      <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" title="Edited" />
                                    ) : savedOnSheet ? (
                                      <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" title="Saved" />
                                    ) : null}
                                  </div>
                                  <div className="text-[11px] text-[#64748b] tabular-nums">
                                    ID: {row.studentCode} · {row.group}
                                  </div>
                                </td>
                                {activeScale.components.map((comp) => {
                                  const val =
                                    comp.key === 'wr' ? row.wr : comp.key === 'mcq' ? row.mcq : row.pr;
                                  const numVal = Number(val);
                                  const isOverMax =
                                    !row.absent &&
                                    val.trim() !== '' &&
                                    Number.isFinite(numVal) &&
                                    numVal > getComponentMax(activeScale, comp.key);
                                  return (
                                    <td key={comp.key} className="py-1.5 px-1.5 text-center">
                                      <input
                                        ref={(el) => setInputRef('entry', row.studentId, comp.key, el)}
                                        type="text"
                                        inputMode="decimal"
                                        enterKeyHint="next"
                                        data-en-num="dec"
                                        lang="en"
                                        disabled={!canEdit || row.absent}
                                        value={row.absent ? '' : val}
                                        placeholder={row.absent ? 'AB' : `0-${comp.max}`}
                                        onChange={(e) =>
                                          updateRowField('entry', row.studentId, comp.key, e.target.value)
                                        }
                                        onKeyDown={(e) =>
                                          handleMarkKeyDown(
                                            e,
                                            'entry',
                                            paginatedEntryRows,
                                            row.studentId,
                                            comp.key
                                          )
                                        }
                                        className={`h-[34px] w-[76px] rounded-[7px] border bg-white px-2 text-center text-[13px] font-semibold text-[#12343a] placeholder:text-[#94a3b8] placeholder:font-normal outline-none focus:ring-2 tabular-nums disabled:bg-slate-100 ${
                                          isOverMax
                                            ? 'border-[#ef4444] text-[#dc2626] focus:border-[#ef4444] focus:ring-[#ef4444]/15'
                                            : 'border-[#b9ddd5] focus:border-[#0f8f7f] focus:ring-[#0f8f7f]/15'
                                        }`}
                                      />
                                      {isOverMax && (
                                        <div className="text-[10px] font-semibold text-[#dc2626] leading-tight mt-0.5">
                                          Max: {comp.max}
                                        </div>
                                      )}
                                    </td>
                                  );
                                })}
                                <td className="py-2 px-2 text-center">
                                  <button
                                    type="button"
                                    disabled={!canEdit}
                                    onClick={() => toggleRowAbsent('entry', row.studentId)}
                                    className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border cursor-pointer transition-colors disabled:opacity-50 ${
                                      row.absent
                                        ? 'bg-[#e11d48] text-white border-[#e11d48]'
                                        : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200'
                                    }`}
                                  >
                                    {row.absent ? 'Absent' : 'Present'}
                                  </button>
                                </td>
                                <td
                                  className={`py-2 px-2 text-right text-[13px] font-bold tabular-nums ${
                                    !disp.hasInput
                                      ? 'text-slate-400'
                                      : disp.isFailed
                                        ? 'text-rose-600'
                                        : 'text-emerald-700'
                                  }`}
                                >
                                  {disp.hasInput ? formatNum2(disp.total) : '-'}
                                </td>
                                <td className="py-2 px-2 text-center text-[12.5px] font-semibold text-[#12343a] tabular-nums">
                                  {disp.hasInput ? formatGpaShort(disp.gpa) : '-'}
                                </td>
                                <td className="py-2 px-2 text-center">
                                  <span
                                    className={`inline-block min-w-[30px] text-[12px] font-bold px-1.5 py-0.5 rounded-[5px] ${
                                      !disp.hasInput
                                        ? 'text-slate-400'
                                        : disp.isFailed
                                          ? 'bg-rose-50 text-rose-700'
                                          : 'bg-emerald-50 text-emerald-700'
                                    }`}
                                  >
                                    {disp.grade}
                                  </span>
                                </td>
                                <td className="py-2 px-2.5 text-[11.5px] text-rose-600 font-medium">
                                  {disp.isFailed ? disp.remark : ''}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="p-2 space-y-2">
                      {paginatedEntryRows.map((row) => {
                        const checked = entrySelectedIds.has(row.studentId);
                        const disp = computeRowDisplay(row, activeScale);
                        const edited = isRowEdited(row);
                        const savedOnSheet = Boolean(loadedSheet?.entries?.[row.studentId]);
                        const colClass =
                          activeScale.components.length >= 3
                            ? 'grid-cols-3'
                            : activeScale.components.length === 2
                              ? 'grid-cols-2'
                              : 'grid-cols-1';
                        return (
                          <div
                            key={row.studentId}
                            className={`border rounded-[11px] bg-white overflow-hidden transition-colors ${
                              row.absent
                                ? 'border-rose-200'
                                : edited
                                  ? 'border-amber-300'
                                  : 'border-[#b9ddd5]'
                            }`}
                          >
                            {/* Compact Card Header */}
                            <div
                              className={`px-2.5 py-2 flex items-center justify-between gap-2 border-b ${
                                row.absent
                                  ? 'bg-rose-50/70 border-rose-200'
                                  : edited
                                    ? 'bg-amber-50/60 border-amber-200'
                                    : 'bg-[#edf9f6] border-[#cbe8e1]'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <TealCheckbox
                                  checked={checked}
                                  onChange={() => {
                                    setEntrySelectedIds((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(row.studentId)) next.delete(row.studentId);
                                      else next.add(row.studentId);
                                      return next;
                                    });
                                  }}
                                  ariaLabel={`Select ${row.name}`}
                                />
                                <span className="inline-flex items-center justify-center min-w-[28px] h-[24px] px-1.5 rounded-[6px] bg-[#0f8f7f] text-white text-[11.5px] font-extrabold shrink-0 tabular-nums">
                                  {formatRollBadge(row.roll)}
                                </span>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-[13px] font-bold text-[#12343a] truncate leading-tight">
                                      {row.name}
                                    </span>
                                    {edited ? (
                                      <span className="text-[9.5px] font-bold px-1.5 py-[1px] rounded bg-amber-200/80 text-amber-900 shrink-0">
                                        Edited
                                      </span>
                                    ) : savedOnSheet ? (
                                      <span className="text-[9.5px] font-bold px-1.5 py-[1px] rounded bg-emerald-100 text-emerald-800 shrink-0">
                                        Saved
                                      </span>
                                    ) : null}
                                  </div>
                                  <div className="text-[10.5px] text-[#526d71] leading-tight mt-0.5 tabular-nums truncate">
                                    ID: {row.studentCode} · {row.group}
                                  </div>
                                </div>
                              </div>

                              <button
                                type="button"
                                disabled={!canEdit}
                                onClick={() => toggleRowAbsent('entry', row.studentId)}
                                className={`text-[11px] font-bold px-2.5 py-1 rounded-full border cursor-pointer shrink-0 transition-colors disabled:opacity-50 ${
                                  row.absent
                                    ? 'bg-[#e11d48] text-white border-[#e11d48]'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200'
                                }`}
                              >
                                {row.absent ? 'Absent' : 'Present'}
                              </button>
                            </div>

                            {/* Side-by-side Marks Grid */}
                            <div className="px-2.5 py-2 space-y-1.5">
                              <div className={`grid ${colClass} gap-2`}>
                                {activeScale.components.map((comp) => {
                                  const val =
                                    comp.key === 'wr' ? row.wr : comp.key === 'mcq' ? row.mcq : row.pr;
                                  const numVal = Number(val);
                                  const isOverMax =
                                    !row.absent &&
                                    val.trim() !== '' &&
                                    Number.isFinite(numVal) &&
                                    numVal > getComponentMax(activeScale, comp.key);
                                  return (
                                    <div key={comp.key}>
                                      <label className="block text-[10.5px] font-bold text-[#334155] mb-0.5 leading-tight">
                                        {comp.label}{' '}
                                        <span className="font-medium text-[#64748b]">
                                          ({comp.max})
                                        </span>
                                      </label>
                                      <input
                                        ref={(el) =>
                                          setInputRef('entry', row.studentId, comp.key, el)
                                        }
                                        type="text"
                                        inputMode="decimal"
                                        enterKeyHint="next"
                                        data-en-num="dec"
                                        lang="en"
                                        disabled={!canEdit || row.absent}
                                        value={row.absent ? '' : val}
                                        placeholder={row.absent ? 'AB' : `0 - ${comp.max}`}
                                        onChange={(e) =>
                                          updateRowField(
                                            'entry',
                                            row.studentId,
                                            comp.key,
                                            e.target.value
                                          )
                                        }
                                        onKeyDown={(e) =>
                                          handleMarkKeyDown(
                                            e,
                                            'entry',
                                            paginatedEntryRows,
                                            row.studentId,
                                            comp.key
                                          )
                                        }
                                        className={`h-[36px] w-full rounded-[8px] border bg-white px-2.5 text-[13.5px] font-bold text-[#12343a] placeholder:text-[#94a3b8] placeholder:font-normal outline-none focus:ring-2 tabular-nums disabled:bg-slate-100 ${
                                          isOverMax
                                            ? 'border-[#ef4444] text-[#dc2626] focus:border-[#ef4444] focus:ring-[#ef4444]/15'
                                            : 'border-[#b9ddd5] focus:border-[#0f8f7f] focus:ring-[#0f8f7f]/15'
                                        }`}
                                      />
                                      {isOverMax && (
                                        <div className="text-[10px] font-semibold text-[#dc2626] mt-0.5 leading-tight">
                                          Max: {comp.max}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>

                              {/* Compact 3-Column Result Strip */}
                              <div
                                className={`grid grid-cols-3 divide-x rounded-[7px] border px-1 py-1 text-center ${
                                  !disp.hasInput
                                    ? 'bg-slate-50 border-slate-200 divide-slate-200 text-slate-500'
                                    : disp.isFailed
                                      ? 'bg-rose-50/70 border-rose-200 divide-rose-200 text-rose-700'
                                      : 'bg-emerald-50/70 border-emerald-200 divide-emerald-200 text-emerald-800'
                                }`}
                              >
                                <div className="px-1">
                                  <span className="text-[10px] font-semibold opacity-75 mr-1">
                                    Total
                                  </span>
                                  <span className="text-[12px] font-extrabold tabular-nums">
                                    {disp.hasInput ? formatNum2(disp.total) : '-'}
                                  </span>
                                </div>
                                <div className="px-1">
                                  <span className="text-[10px] font-semibold opacity-75 mr-1">
                                    GP
                                  </span>
                                  <span className="text-[12px] font-extrabold tabular-nums">
                                    {disp.hasInput ? formatGpaShort(disp.gpa) : '-'}
                                  </span>
                                </div>
                                <div className="px-1">
                                  <span className="text-[10px] font-semibold opacity-75 mr-1">
                                    Grade
                                  </span>
                                  <span className="text-[12px] font-extrabold">{disp.grade}</span>
                                </div>
                              </div>

                              {/* Remark shown only when failed or absent */}
                              {disp.isFailed && (
                                <div className="text-[11px] font-semibold text-rose-600 px-0.5 leading-snug">
                                  {disp.remark}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <TealPagination
                    totalCount={filteredEntryRows.length}
                    rowsPerPage={entryRowsPerPage}
                    currentPage={entryPage}
                    onRowsPerPageChange={(n) => {
                      setEntryRowsPerPage(n);
                      setEntryPage(1);
                    }}
                    onPageChange={setEntryPage}
                  />
                </>
              )}
            </div>
          </div>

          {/* Sticky Floating Save Bar */}
          {entrySearched && entryRows.length > 0 && (
            <div className="sticky bottom-[68px] md:bottom-3 z-30 rounded-[12px] border border-[#0f8f7f]/45 bg-white/95 backdrop-blur-md shadow-[0_8px_24px_rgba(15,143,127,0.16)] px-3 py-2.5 flex items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] font-semibold text-[#12343a]">
                <span className="tabular-nums">
                  Selected: <strong>{entrySelectedIds.size}</strong>
                </span>
                <span
                  className={`tabular-nums px-2 py-0.5 rounded-full text-[11.5px] font-bold ${
                    entryStats.edited > 0
                      ? 'bg-amber-100 text-amber-900'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  Unsaved: {entryStats.edited}
                </span>
              </div>
              <button
                type="button"
                disabled={saving || !canEdit || entrySelectedIds.size === 0}
                onClick={() => void handleSaveMarks('entry')}
                style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
                className="h-[40px] px-5 rounded-[8px] text-white font-bold text-[13.5px] flex items-center justify-center gap-1.5 hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                <span>Save</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Mark update */}
      {activeTab === 'update' && (
        <div className="mt-[12px] space-y-3 pb-4">
          {/* Marking scale & Overall pass rules Card */}
          {updateSearched && activeScale && (
            <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[16px] space-y-3">
              <div>
                <div className="text-[13.5px] font-bold text-[#12343a] mb-1.5">Marking scale</div>
                <div className="border border-[#e2e8f0] rounded-[14px] bg-white p-[10px]">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {activeScale.components.map((comp) => (
                      <div
                        key={comp.key}
                        className="border border-[#98d9cc] rounded-[10px] bg-white overflow-hidden"
                      >
                        <div className="bg-[#e1f5f0] border-b border-[#98d9cc] px-3 py-1.5">
                          <span className="text-[12.5px] font-bold text-[#12343a]">{comp.label}</span>
                        </div>
                        <div className="px-3 py-1.5 grid grid-cols-3 gap-2 text-center">
                          <div>
                            <div className="text-[10.5px] font-semibold text-[#64748b]">Total</div>
                            <div className="text-[12.5px] font-bold text-[#12343a] tabular-nums">
                              {formatNum2(comp.max)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10.5px] font-semibold text-[#64748b]">Pass</div>
                            <div className="text-[12.5px] font-bold text-[#12343a] tabular-nums">
                              {formatNum2(comp.pass)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10.5px] font-semibold text-[#64748b]">Conv.</div>
                            <div className="text-[12.5px] font-bold text-[#12343a] tabular-nums">
                              {formatNum2(comp.conversion)}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#98d9cc] bg-[#f4fbf9] px-3 py-2 text-[12.5px] text-[#12343a]">
                <span>
                  <strong>Overall pass mark:</strong> {formatNum2(activeScale.overallPassMarkPct)}%
                </span>
                <span>
                  <strong>Rounding:</strong> {activeScale.roundingLabel}
                </span>
              </div>
            </div>
          )}

          {/* Update Records Card */}
          <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[16px]">
            {/* Export Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
              <button
                type="button"
                disabled={!updateSearched || filteredUpdateRows.length === 0}
                onClick={handleDownloadMarksExcel}
                style={{ background: 'linear-gradient(135deg, #22a06b 0%, #146c43 100%)' }}
                className="w-full min-h-[42px] rounded-[8px] text-white font-semibold text-[13.5px] flex items-center justify-center gap-2 hover:brightness-105 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"
                    stroke="#ffffff"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M14 2V8H20"
                    stroke="#ffffff"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M8 13H16M8 17H16M12 10V20"
                    stroke="#ffffff"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>1. Download Excel</span>
              </button>

              <button
                type="button"
                disabled={exportingPdf || !updateSearched || filteredUpdateRows.length === 0}
                onClick={() => void handleDownloadMarksPdf()}
                style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
                className="w-full min-h-[42px] rounded-[8px] text-white font-semibold text-[13.5px] flex items-center justify-center gap-2 hover:brightness-105 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {exportingPdf ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"
                      stroke="#ffffff"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M14 2V8H20"
                      stroke="#ffffff"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M8 14H16M8 18H13"
                      stroke="#ffffff"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
                <span>2. Download PDF</span>
              </button>
            </div>

            {/* Draft Recovery Banner */}
            {pendingDraft && pendingDraft.tab === 'update' && (
              <div className="mb-3 rounded-[10px] border border-amber-300 bg-amber-50 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[12.5px] font-medium text-amber-900">
                  <RotateCcw className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    Unsaved draft found for <strong>{pendingDraft.count}</strong> student(s) (
                    {formatDraftAge(pendingDraft.savedAt)}).
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleRestoreDraft}
                    className="h-[30px] px-3 rounded-[7px] bg-amber-600 text-white text-[12px] font-semibold hover:bg-amber-700 cursor-pointer"
                  >
                    Restore Draft
                  </button>
                  <button
                    type="button"
                    onClick={handleDiscardDraft}
                    className="h-[30px] px-2.5 rounded-[7px] border border-amber-300 bg-white text-amber-900 text-[12px] font-semibold hover:bg-amber-100 cursor-pointer"
                  >
                    Discard
                  </button>
                </div>
              </div>
            )}

            {/* Live Progress Summary Strip */}
            {updateSearched && updateRows.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 mb-3">
                {[
                  { id: 'all' as QuickFilterId, label: 'Total', value: updateStats.total, cls: 'bg-slate-50 border-slate-200 text-slate-800' },
                  { id: 'entered' as QuickFilterId, label: 'Entered', value: updateStats.entered, cls: 'bg-teal-50 border-teal-200 text-teal-800' },
                  { id: 'edited' as QuickFilterId, label: 'Edited', value: updateStats.edited, cls: 'bg-amber-50 border-amber-200 text-amber-800' },
                  { id: 'absent' as QuickFilterId, label: 'Absent', value: updateStats.absent, cls: 'bg-rose-50 border-rose-200 text-rose-700' },
                  { id: 'passed' as QuickFilterId, label: 'Pass', value: updateStats.pass, cls: 'bg-emerald-50 border-emerald-200 text-emerald-800' },
                  { id: 'failed' as QuickFilterId, label: 'Fail', value: updateStats.fail, cls: 'bg-red-50 border-red-200 text-red-700' },
                ].map((stat) => (
                  <button
                    key={stat.label}
                    type="button"
                    onClick={() => {
                      setUpdateQuickFilter(stat.id);
                      setUpdatePage(1);
                    }}
                    className={`rounded-[9px] border px-2 py-1.5 text-center transition-all cursor-pointer hover:brightness-95 ${stat.cls}`}
                  >
                    <div className="text-[15px] font-extrabold leading-tight tabular-nums">
                      {stat.value}
                    </div>
                    <div className="text-[10.5px] font-semibold opacity-80 leading-tight mt-0.5">
                      {stat.label}
                    </div>
                  </button>
                ))}
              </div>
            )}

            {/* Quick Filter Chips + Search + View Toggle */}
            <div className="flex flex-col gap-2 mb-3">
              {updateSearched && updateRows.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {(
                      [
                        { id: 'all', label: 'All', count: updateStats.total },
                        { id: 'edited', label: 'Edited', count: updateStats.edited },
                        { id: 'absent', label: 'Absent', count: updateStats.absent },
                        { id: 'failed', label: 'Failed', count: updateStats.fail },
                        { id: 'entered', label: 'Entered', count: updateStats.entered },
                      ] as { id: QuickFilterId; label: string; count: number }[]
                    ).map((chip) => {
                      const active = updateQuickFilter === chip.id;
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          onClick={() => {
                            setUpdateQuickFilter(chip.id);
                            setUpdatePage(1);
                          }}
                          className={`shrink-0 h-[30px] px-2.5 rounded-full border text-[11.5px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#0f8f7f] border-[#0f8f7f] text-white'
                              : 'bg-white border-[#cbd5e1] text-[#334155] hover:border-[#0f8f7f]'
                          }`}
                        >
                          <span>{chip.label}</span>
                          <span
                            className={`text-[10.5px] tabular-nums px-1.5 rounded-full ${
                              active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {chip.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="inline-flex rounded-[8px] border border-[#b9ddd5] bg-[#f8fafc] p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setViewMode('cards')}
                      title="Card view"
                      aria-label="Card view"
                      className={`h-[28px] w-[30px] rounded-[6px] flex items-center justify-center cursor-pointer transition-colors ${
                        viewMode === 'cards'
                          ? 'bg-[#0f8f7f] text-white'
                          : 'text-[#64748b] hover:text-[#12343a]'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('table')}
                      title="Table view"
                      aria-label="Table view"
                      className={`h-[28px] w-[30px] rounded-[6px] flex items-center justify-center cursor-pointer transition-colors ${
                        viewMode === 'table'
                          ? 'bg-[#0f8f7f] text-white'
                          : 'text-[#64748b] hover:text-[#12343a]'
                      }`}
                    >
                      <Table2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <input
                  type="text"
                  value={updateKeyword}
                  onChange={(e) => {
                    setUpdateKeyword(e.target.value);
                    setUpdatePage(1);
                  }}
                  placeholder="Search by name, ID, roll or group..."
                  className="flex-1 h-[40px] rounded-[8px] border border-[#b9ddd5] bg-white px-[10.5px] text-[13.5px] text-[#12343a] placeholder:text-[#86aaa6] outline-none focus:border-[#0f8f7f] focus:ring-2 focus:ring-[#0f8f7f]/15"
                />
                <span className="text-[12px] font-bold text-[#12343a] shrink-0 tabular-nums">
                  {filteredUpdateRows.length} rows
                </span>
              </div>
            </div>

            <div className="border border-[#e2e8f0] rounded-[14px] overflow-hidden shadow-[0_2px_8px_rgba(0,0,0,0.03)] bg-white">
              {!updateSearched || filteredUpdateRows.length === 0 || !activeScale ? (
                <TealEmptyBox title="No data found" subtitle="There are no records to display." />
              ) : (
                <>
                  {/* Select All Bar */}
                  <div className="bg-[#e1f5f0] border-b border-[#98d9cc] px-3 py-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <TealCheckbox
                        checked={allUpdateChecked}
                        onChange={toggleAllUpdate}
                        ariaLabel="Select all students"
                      />
                      <span className="text-[12.5px] font-bold text-[#12343a]">Select All</span>
                    </div>
                    <span className="text-[12px] font-semibold text-[#0e687f] tabular-nums">
                      Selected: {updateSelectedIds.size} / {updateRows.length}
                    </span>
                  </div>

                  {viewMode === 'table' ? (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[680px] border-collapse text-left">
                        <thead>
                          <tr className="bg-[#f0faf7] border-b border-[#b9ddd5] text-[11.5px] font-bold text-[#12343a]">
                            <th className="py-2 px-2.5 w-[38px]"></th>
                            <th className="py-2 px-2 w-[54px]">Roll</th>
                            <th className="py-2 px-2">Student</th>
                            {activeScale.components.map((comp) => (
                              <th key={comp.key} className="py-2 px-2 w-[96px] text-center">
                                {comp.label}{' '}
                                <span className="font-normal text-[#64748b]">({comp.max})</span>
                              </th>
                            ))}
                            <th className="py-2 px-2 w-[84px] text-center">Status</th>
                            <th className="py-2 px-2 w-[66px] text-right">Total</th>
                            <th className="py-2 px-2 w-[50px] text-center">GP</th>
                            <th className="py-2 px-2 w-[56px] text-center">Grade</th>
                            <th className="py-2 px-2.5 min-w-[110px]">Remark</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#e2e8f0]">
                          {paginatedUpdateRows.map((row) => {
                            const checked = updateSelectedIds.has(row.studentId);
                            const disp = computeRowDisplay(row, activeScale);
                            const edited = isRowEdited(row);
                            return (
                              <tr
                                key={row.studentId}
                                className={`transition-colors ${
                                  row.absent
                                    ? 'bg-rose-50/40'
                                    : edited
                                      ? 'bg-amber-50/35'
                                      : 'hover:bg-[#f8fcfb]'
                                }`}
                              >
                                <td className="py-2 px-2.5">
                                  <TealCheckbox
                                    checked={checked}
                                    onChange={() => {
                                      setUpdateSelectedIds((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(row.studentId)) next.delete(row.studentId);
                                        else next.add(row.studentId);
                                        return next;
                                      });
                                    }}
                                    ariaLabel={`Select ${row.name}`}
                                  />
                                </td>
                                <td className="py-2 px-2">
                                  <span className="inline-flex items-center justify-center min-w-[30px] h-[24px] px-1.5 rounded-[6px] bg-[#e1f5f0] text-[#0e687f] text-[12px] font-extrabold tabular-nums">
                                    {formatRollBadge(row.roll)}
                                  </span>
                                </td>
                                <td className="py-2 px-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-[13px] font-bold text-[#12343a] truncate max-w-[190px]">
                                      {row.name}
                                    </span>
                                    {edited ? (
                                      <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" title="Edited" />
                                    ) : (
                                      <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" title="Saved" />
                                    )}
                                  </div>
                                  <div className="text-[11px] text-[#64748b] tabular-nums">
                                    ID: {row.studentCode} · {row.group}
                                  </div>
                                </td>
                                {activeScale.components.map((comp) => {
                                  const val =
                                    comp.key === 'wr' ? row.wr : comp.key === 'mcq' ? row.mcq : row.pr;
                                  const savedPlaceholder =
                                    comp.key === 'wr'
                                      ? row.savedWr
                                      : comp.key === 'mcq'
                                        ? row.savedMcq
                                        : row.savedPr;
                                  const numVal = Number(val);
                                  const isOverMax =
                                    !row.absent &&
                                    val.trim() !== '' &&
                                    Number.isFinite(numVal) &&
                                    numVal > getComponentMax(activeScale, comp.key);
                                  return (
                                    <td key={comp.key} className="py-1.5 px-1.5 text-center">
                                      <input
                                        ref={(el) => setInputRef('update', row.studentId, comp.key, el)}
                                        type="text"
                                        inputMode="decimal"
                                        enterKeyHint="next"
                                        data-en-num="dec"
                                        lang="en"
                                        disabled={!canEdit || row.absent}
                                        value={row.absent ? '' : val}
                                        placeholder={row.absent ? 'AB' : savedPlaceholder}
                                        onChange={(e) =>
                                          updateRowField(
                                            'update',
                                            row.studentId,
                                            comp.key,
                                            e.target.value
                                          )
                                        }
                                        onKeyDown={(e) =>
                                          handleMarkKeyDown(
                                            e,
                                            'update',
                                            paginatedUpdateRows,
                                            row.studentId,
                                            comp.key
                                          )
                                        }
                                        className={`h-[34px] w-[76px] rounded-[7px] border bg-white px-2 text-center text-[13px] font-semibold text-[#12343a] placeholder:text-[#94a3b8] placeholder:font-normal outline-none focus:ring-2 tabular-nums disabled:bg-slate-100 ${
                                          isOverMax
                                            ? 'border-[#ef4444] text-[#dc2626] focus:border-[#ef4444] focus:ring-[#ef4444]/15'
                                            : 'border-[#b9ddd5] focus:border-[#0f8f7f] focus:ring-[#0f8f7f]/15'
                                        }`}
                                      />
                                      {isOverMax && (
                                        <div className="text-[10px] font-semibold text-[#dc2626] leading-tight mt-0.5">
                                          Max: {comp.max}
                                        </div>
                                      )}
                                    </td>
                                  );
                                })}
                                <td className="py-2 px-2 text-center">
                                  <button
                                    type="button"
                                    disabled={!canEdit}
                                    onClick={() => toggleRowAbsent('update', row.studentId)}
                                    className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border cursor-pointer transition-colors disabled:opacity-50 ${
                                      row.absent
                                        ? 'bg-[#e11d48] text-white border-[#e11d48]'
                                        : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200'
                                    }`}
                                  >
                                    {row.absent ? 'Absent' : 'Present'}
                                  </button>
                                </td>
                                <td
                                  className={`py-2 px-2 text-right text-[13px] font-bold tabular-nums ${
                                    disp.isFailed ? 'text-rose-600' : 'text-emerald-700'
                                  }`}
                                >
                                  {formatNum2(disp.total)}
                                </td>
                                <td className="py-2 px-2 text-center text-[12.5px] font-semibold text-[#12343a] tabular-nums">
                                  {formatGpaShort(disp.gpa)}
                                </td>
                                <td className="py-2 px-2 text-center">
                                  <span
                                    className={`inline-block min-w-[30px] text-[12px] font-bold px-1.5 py-0.5 rounded-[5px] ${
                                      disp.isFailed
                                        ? 'bg-rose-50 text-rose-700'
                                        : 'bg-emerald-50 text-emerald-700'
                                    }`}
                                  >
                                    {disp.grade}
                                  </span>
                                </td>
                                <td className="py-2 px-2.5 text-[11.5px] text-rose-600 font-medium">
                                  {disp.isFailed ? disp.remark : ''}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="p-2 space-y-2">
                      {paginatedUpdateRows.map((row) => {
                        const checked = updateSelectedIds.has(row.studentId);
                        const disp = computeRowDisplay(row, activeScale);
                        const edited = isRowEdited(row);
                        const colClass =
                          activeScale.components.length >= 3
                            ? 'grid-cols-3'
                            : activeScale.components.length === 2
                              ? 'grid-cols-2'
                              : 'grid-cols-1';
                        return (
                          <div
                            key={row.studentId}
                            className={`border rounded-[11px] bg-white overflow-hidden transition-colors ${
                              row.absent
                                ? 'border-rose-200'
                                : edited
                                  ? 'border-amber-300'
                                  : 'border-[#b9ddd5]'
                            }`}
                          >
                            {/* Compact Card Header */}
                            <div
                              className={`px-2.5 py-2 flex items-center justify-between gap-2 border-b ${
                                row.absent
                                  ? 'bg-rose-50/70 border-rose-200'
                                  : edited
                                    ? 'bg-amber-50/60 border-amber-200'
                                    : 'bg-[#edf9f6] border-[#cbe8e1]'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <TealCheckbox
                                  checked={checked}
                                  onChange={() => {
                                    setUpdateSelectedIds((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(row.studentId)) next.delete(row.studentId);
                                      else next.add(row.studentId);
                                      return next;
                                    });
                                  }}
                                  ariaLabel={`Select ${row.name}`}
                                />
                                <span className="inline-flex items-center justify-center min-w-[28px] h-[24px] px-1.5 rounded-[6px] bg-[#0f8f7f] text-white text-[11.5px] font-extrabold shrink-0 tabular-nums">
                                  {formatRollBadge(row.roll)}
                                </span>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-[13px] font-bold text-[#12343a] truncate leading-tight">
                                      {row.name}
                                    </span>
                                    {edited ? (
                                      <span className="text-[9.5px] font-bold px-1.5 py-[1px] rounded bg-amber-200/80 text-amber-900 shrink-0">
                                        Edited
                                      </span>
                                    ) : (
                                      <span className="text-[9.5px] font-bold px-1.5 py-[1px] rounded bg-emerald-100 text-emerald-800 shrink-0">
                                        Saved
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10.5px] text-[#526d71] leading-tight mt-0.5 tabular-nums truncate">
                                    ID: {row.studentCode} · {row.group}
                                  </div>
                                </div>
                              </div>

                              <button
                                type="button"
                                disabled={!canEdit}
                                onClick={() => toggleRowAbsent('update', row.studentId)}
                                className={`text-[11px] font-bold px-2.5 py-1 rounded-full border cursor-pointer shrink-0 transition-colors disabled:opacity-50 ${
                                  row.absent
                                    ? 'bg-[#e11d48] text-white border-[#e11d48]'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200'
                                }`}
                              >
                                {row.absent ? 'Absent' : 'Present'}
                              </button>
                            </div>

                            {/* Side-by-side Marks Grid */}
                            <div className="px-2.5 py-2 space-y-1.5">
                              <div className={`grid ${colClass} gap-2`}>
                                {activeScale.components.map((comp) => {
                                  const val =
                                    comp.key === 'wr' ? row.wr : comp.key === 'mcq' ? row.mcq : row.pr;
                                  const savedPlaceholder =
                                    comp.key === 'wr'
                                      ? row.savedWr
                                      : comp.key === 'mcq'
                                        ? row.savedMcq
                                        : row.savedPr;
                                  const numVal = Number(val);
                                  const isOverMax =
                                    !row.absent &&
                                    val.trim() !== '' &&
                                    Number.isFinite(numVal) &&
                                    numVal > getComponentMax(activeScale, comp.key);
                                  return (
                                    <div key={comp.key}>
                                      <label className="block text-[10.5px] font-bold text-[#334155] mb-0.5 leading-tight">
                                        {comp.label}{' '}
                                        <span className="font-medium text-[#64748b]">
                                          ({comp.max})
                                        </span>
                                      </label>
                                      <input
                                        ref={(el) =>
                                          setInputRef('update', row.studentId, comp.key, el)
                                        }
                                        type="text"
                                        inputMode="decimal"
                                        enterKeyHint="next"
                                        data-en-num="dec"
                                        lang="en"
                                        disabled={!canEdit || row.absent}
                                        value={row.absent ? '' : val}
                                        placeholder={row.absent ? 'AB' : savedPlaceholder}
                                        onChange={(e) =>
                                          updateRowField(
                                            'update',
                                            row.studentId,
                                            comp.key,
                                            e.target.value
                                          )
                                        }
                                        onKeyDown={(e) =>
                                          handleMarkKeyDown(
                                            e,
                                            'update',
                                            paginatedUpdateRows,
                                            row.studentId,
                                            comp.key
                                          )
                                        }
                                        className={`h-[36px] w-full rounded-[8px] border bg-white px-2.5 text-[13.5px] font-bold text-[#12343a] placeholder:text-[#94a3b8] placeholder:font-normal outline-none focus:ring-2 tabular-nums disabled:bg-slate-100 ${
                                          isOverMax
                                            ? 'border-[#ef4444] text-[#dc2626] focus:border-[#ef4444] focus:ring-[#ef4444]/15'
                                            : 'border-[#b9ddd5] focus:border-[#0f8f7f] focus:ring-[#0f8f7f]/15'
                                        }`}
                                      />
                                      {isOverMax && (
                                        <div className="text-[10px] font-semibold text-[#dc2626] mt-0.5 leading-tight">
                                          Max: {comp.max}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>

                              {/* Compact 3-Column Result Strip */}
                              <div
                                className={`grid grid-cols-3 divide-x rounded-[7px] border px-1 py-1 text-center ${
                                  disp.isFailed
                                    ? 'bg-rose-50/70 border-rose-200 divide-rose-200 text-rose-700'
                                    : 'bg-emerald-50/70 border-emerald-200 divide-emerald-200 text-emerald-800'
                                }`}
                              >
                                <div className="px-1">
                                  <span className="text-[10px] font-semibold opacity-75 mr-1">
                                    Total
                                  </span>
                                  <span className="text-[12px] font-extrabold tabular-nums">
                                    {formatNum2(disp.total)}
                                  </span>
                                </div>
                                <div className="px-1">
                                  <span className="text-[10px] font-semibold opacity-75 mr-1">
                                    GP
                                  </span>
                                  <span className="text-[12px] font-extrabold tabular-nums">
                                    {formatGpaShort(disp.gpa)}
                                  </span>
                                </div>
                                <div className="px-1">
                                  <span className="text-[10px] font-semibold opacity-75 mr-1">
                                    Grade
                                  </span>
                                  <span className="text-[12px] font-extrabold">{disp.grade}</span>
                                </div>
                              </div>

                              {/* Remark shown only when failed or absent */}
                              {disp.isFailed && (
                                <div className="text-[11px] font-semibold text-rose-600 px-0.5 leading-snug">
                                  {disp.remark}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <TealPagination
                    totalCount={filteredUpdateRows.length}
                    rowsPerPage={updateRowsPerPage}
                    currentPage={updatePage}
                    onRowsPerPageChange={(n) => {
                      setUpdateRowsPerPage(n);
                      setUpdatePage(1);
                    }}
                    onPageChange={setUpdatePage}
                  />
                </>
              )}
            </div>
          </div>

          {/* Sticky Floating Action Bar */}
          {updateSearched && updateRows.length > 0 && (
            <div className="sticky bottom-[68px] md:bottom-3 z-30 rounded-[12px] border border-[#0f8f7f]/45 bg-white/95 backdrop-blur-md shadow-[0_8px_24px_rgba(15,143,127,0.16)] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[12px] font-semibold text-[#12343a]">
                <span className="tabular-nums">
                  Selected: <strong>{updateSelectedIds.size}</strong>
                </span>
                <span
                  className={`tabular-nums px-2 py-0.5 rounded-full text-[11.5px] font-bold ${
                    updateStats.edited > 0
                      ? 'bg-amber-100 text-amber-900'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  Unsaved: {updateStats.edited}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={deleting || !canEdit || updateSelectedIds.size === 0}
                  onClick={() => setConfirmDeleteOpen(true)}
                  style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
                  className="h-[40px] px-3.5 rounded-[8px] text-white font-bold text-[13px] flex items-center justify-center gap-1.5 hover:brightness-105 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
                <button
                  type="button"
                  disabled={saving || !canEdit || updateSelectedIds.size === 0}
                  onClick={() => void handleSaveMarks('update')}
                  style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
                  className="h-[40px] px-4 rounded-[8px] text-white font-bold text-[13px] flex items-center justify-center gap-1.5 hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Check className="w-4 h-4" strokeWidth={2.6} />
                  )}
                  <span>Update</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Inline Delete Confirmation Modal */}
      {confirmDeleteOpen && (
        <div className="fixed inset-0 z-[200] bg-black/45 flex items-center justify-center p-4">
          <div className="w-full max-w-[400px] bg-white rounded-[14px] border border-[#b9ddd5] shadow-xl overflow-hidden">
            <div className="px-4 py-3 bg-[#e1f5f0] border-b border-[#98d9cc] flex items-center justify-between">
              <span className="text-[14px] font-bold text-[#12343a]">Confirm Delete</span>
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="text-[#64748b] hover:text-[#12343a] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 text-[13.5px] text-[#334155]">
              Are you sure you want to permanently delete saved marks for{' '}
              <span className="font-bold text-[#12343a]">{updateSelectedIds.size}</span> selected
              student(s)?
            </div>
            <div className="px-4 py-3 bg-[#f8fafc] border-t border-[#e2e8f0] flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDeleteOpen(false)}
                className="px-4 h-[38px] rounded-[8px] border border-[#cbd5e1] bg-white text-[13px] font-semibold text-[#334155] hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
                className="px-4 h-[38px] rounded-[8px] text-[13px] font-semibold text-white flex items-center gap-1.5 hover:brightness-105 cursor-pointer disabled:opacity-60"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
