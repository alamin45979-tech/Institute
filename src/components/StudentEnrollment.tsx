import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Keyboard,
  Loader2,
  Plus,
  Save,
  Table2,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  enrollStudentsBatch,
  generateNextSixDigitStudentCode,
  isValidSixDigitStudentCode,
} from '../services/studentService';
import { dispatchSmsCampaign } from '../services/utilitiesService';
import {
  hasDigitsInName,
  isValidPhone11,
  sanitizeDigitsOnly,
  sanitizeNameOnly,
  transliterateEnToBn,
} from '../lib/inputValidation';
import { compressImageFileToDataUrl } from '../lib/imageUtils';
import { useLanguage } from '../lib/i18n';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  Institute,
  InstituteStats,
  StudentCategory,
  StudentGender,
  StudentRecord,
  StudentReligion,
} from '../types/portal';

interface StudentEnrollmentProps {
  institute: Institute;
  currentUid: string;
  canEdit?: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig?: ClassMappingsPayload;
  students?: StudentRecord[];
  existingStudentsCount: number;
  initialTab?: 'manual' | 'csv';
  onEnrolled: (allStudents: StudentRecord[], nextStats: InstituteStats) => void;
}

type EntryMode = 'quick' | 'form' | 'import';

interface DraftStudentRow {
  tempId: string;
  studentCode: string;
  roll: string;
  name: string;
  nameBnManual?: string;
  fatherName: string;
  fatherNameBnManual?: string;
  motherName: string;
  motherNameBnManual?: string;
  dateOfBirth: string;
  gender: '' | 'Male' | 'Female';
  religion: '' | 'Islam' | 'Hinduism' | 'Christianity' | 'Buddhism';
  birthRegNo: string;
  guardianPhone: string;
  presentAddress: string;
  photoUrl?: string;
}

interface RowValidationIssue {
  roll?: string;
  studentCode?: string;
  name?: string;
  fatherName?: string;
  motherName?: string;
  gender?: string;
  religion?: string;
  guardianPhone?: string;
  birthRegNo?: string;
  messages: string[];
  isEmpty: boolean;
  isComplete: boolean;
}

interface PlacementCombo {
  key: string;
  label: string;
  className: string;
  shift: string;
  section: string;
  groups: string[];
}

interface SavedEnrollDefaults {
  academicYear?: string;
  session?: string;
  department?: string;
  comboKey?: string;
  group?: string;
  category?: string;
  idMode?: 'custom' | 'auto';
  entryMode?: EntryMode;
}

const DEFAULT_CATEGORIES: StudentCategory[] = ['General', 'Scholarship', 'Special', 'Residential'];
const SENIOR_STREAM_GROUPS = ['Science', 'Business Studies', 'Humanities'];

function defaultsStorageKey(instituteId: string): string {
  return `ip_enroll_defaults_v1_${instituteId}`;
}

function loadSavedDefaults(instituteId: string): SavedEnrollDefaults {
  try {
    const raw = window.localStorage.getItem(defaultsStorageKey(instituteId));
    if (!raw) return {};
    return JSON.parse(raw) as SavedEnrollDefaults;
  } catch {
    return {};
  }
}

function saveDefaults(instituteId: string, patch: SavedEnrollDefaults): void {
  try {
    window.localStorage.setItem(defaultsStorageKey(instituteId), JSON.stringify(patch));
  } catch {
    // Ignore storage quota errors
  }
}

function normalizeCategory(val: string): StudentCategory {
  if (val === 'Scholarship' || val === 'Special' || val === 'Residential') return val;
  return 'General';
}

function normalizeGender(val: string): '' | 'Male' | 'Female' {
  const low = (val || '').trim().toLowerCase();
  if (low === 'male' || low === 'm' || low === 'boy' || low === 'ছাত্র' || low === 'পুরুষ') {
    return 'Male';
  }
  if (low === 'female' || low === 'f' || low === 'girl' || low === 'ছাত্রী' || low === 'মহিলা') {
    return 'Female';
  }
  return '';
}

function normalizeReligion(
  val: string
): '' | 'Islam' | 'Hinduism' | 'Christianity' | 'Buddhism' {
  const low = (val || '').trim().toLowerCase();
  if (low === 'islam' || low === 'muslim' || low === 'ইসলাম') return 'Islam';
  if (low === 'hinduism' || low === 'hindu' || low === 'হিন্দু') return 'Hinduism';
  if (low === 'christianity' || low === 'christian' || low === 'খ্রিস্টান') return 'Christianity';
  if (low === 'buddhism' || low === 'buddhist' || low === 'বৌদ্ধ') return 'Buddhism';
  return '';
}

function isJuniorCommonGroupClass(className: string): boolean {
  const n = className
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09ff]+/g, ' ')
    .trim();
  if (!n) return false;
  return (
    /\b(six|seven|eight|6|7|8|vi|vii|viii)\b/i.test(n) ||
    /(?:^|\s)(ষষ্ঠ|সপ্তম|অষ্টম|৬|৭|৮)(?:\s|$)/.test(n)
  );
}

function isSeniorStreamClass(className: string): boolean {
  const n = className
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09ff]+/g, ' ')
    .trim();
  if (!n) return false;
  return (
    /\b(nine|ten|9|10|ix|x)\b/i.test(n) ||
    /(?:^|\s)(নবম|দশম|৯|১০)(?:\s|$)/.test(n)
  );
}

function getCommonGroupLabel(groups: string[]): string {
  const found = groups.find((g) => {
    const low = g.trim().toLowerCase();
    return (
      low === 'common' ||
      low === 'common group' ||
      low === 'general' ||
      low === 'কমন' ||
      low === 'সাধারণ'
    );
  });
  return found || 'Common';
}

function normalizeExcelDate(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const mm = String(parsed.m).padStart(2, '0');
      const dd = String(parsed.d).padStart(2, '0');
      return `${parsed.y}-${mm}-${dd}`;
    }
  }
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    return `${dmy[3]}-${mm}-${dd}`;
  }
  return '';
}

function createEmptyRow(index: number, autoRoll = ''): DraftStudentRow {
  return {
    tempId: `draft_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`,
    studentCode: '',
    roll: autoRoll,
    name: '',
    fatherName: '',
    motherName: '',
    dateOfBirth: '',
    gender: 'Male',
    religion: 'Islam',
    birthRegNo: '',
    guardianPhone: '',
    presentAddress: '',
  };
}

function isRowBlank(r: DraftStudentRow): boolean {
  return (
    !r.name.trim() &&
    !r.fatherName.trim() &&
    !r.motherName.trim() &&
    !r.guardianPhone.trim() &&
    !r.studentCode.trim() &&
    !r.birthRegNo.trim() &&
    !r.presentAddress.trim() &&
    !r.photoUrl
  );
}

export const StudentEnrollment: React.FC<StudentEnrollmentProps> = ({
  institute,
  currentUid,
  canEdit = true,
  masterConfig,
  mappingsConfig,
  students = [],
  existingStudentsCount,
  initialTab,
  onEnrolled,
}) => {
  const { tx } = useLanguage();
  const savedDefaults = useMemo(() => loadSavedDefaults(institute.id), [institute.id]);

  const [entryMode, setEntryMode] = useState<EntryMode>(() => {
    if (initialTab === 'csv') return 'import';
    if (initialTab === 'manual') {
      return savedDefaults.entryMode === 'quick' || savedDefaults.entryMode === 'form'
        ? savedDefaults.entryMode
        : 'quick';
    }
    return savedDefaults.entryMode || 'quick';
  });

  useEffect(() => {
    if (initialTab === 'csv') setEntryMode('import');
    else if (initialTab === 'manual' && entryMode === 'import') setEntryMode('quick');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab]);

  // Smart Placement Defaults (remembered per institute)
  const [academicYear, setAcademicYear] = useState(() => {
    const years = masterConfig.academicYears || [];
    if (savedDefaults.academicYear && years.includes(savedDefaults.academicYear)) {
      return savedDefaults.academicYear;
    }
    return masterConfig.activeYear || years[0] || '2026';
  });

  const [session, setSession] = useState(() => {
    const list = masterConfig.sessions || [];
    if (savedDefaults.session && list.includes(savedDefaults.session)) {
      return savedDefaults.session;
    }
    return list[0] || 'N/A';
  });

  const [department, setDepartment] = useState(() => {
    const list = masterConfig.departments || [];
    if (savedDefaults.department && list.includes(savedDefaults.department)) {
      return savedDefaults.department;
    }
    return list[0] || 'School';
  });

  const [comboKey, setComboKey] = useState(() => savedDefaults.comboKey || '');
  const [group, setGroup] = useState(() => savedDefaults.group || '');
  const [category, setCategory] = useState(() => {
    const rawCats = masterConfig.studentCategories || [];
    const cats = rawCats.length > 0 ? rawCats : DEFAULT_CATEGORIES;
    if (savedDefaults.category && cats.includes(savedDefaults.category)) {
      return savedDefaults.category;
    }
    return cats[0] || 'General';
  });
  const [idMode, setIdMode] = useState<'custom' | 'auto'>(savedDefaults.idMode || 'auto');
  const [showPlacementEditor, setShowPlacementEditor] = useState(false);

  const commonGroupLabel = useMemo(
    () => getCommonGroupLabel(masterConfig.groups || []),
    [masterConfig.groups]
  );

  const classShiftSectionCombos = useMemo<PlacementCombo[]>(() => {
    if (!department) return [];
    const activeMappings = (mappingsConfig?.rows || []).filter(
      (m) =>
        m.active !== false &&
        m.department === department &&
        (!academicYear || !m.academicYear || m.academicYear === academicYear) &&
        (!session || !m.session || m.session === session)
    );

    const fallbackMappings =
      activeMappings.length > 0
        ? activeMappings
        : (mappingsConfig?.rows || []).filter(
            (m) => m.active !== false && m.department === department
          );

    const seen = new Set<string>();
    const combos: PlacementCombo[] = [];

    if (fallbackMappings.length > 0) {
      for (const m of fallbackMappings) {
        const secs = m.sections && m.sections.length > 0 ? m.sections : masterConfig.sections;
        const grps = isJuniorCommonGroupClass(m.className)
          ? [commonGroupLabel]
          : isSeniorStreamClass(m.className)
            ? SENIOR_STREAM_GROUPS
            : m.groups && m.groups.length > 0
              ? m.groups
              : masterConfig.groups;
        for (const sec of secs) {
          const key = `${m.className}|||${m.shift}|||${sec}`;
          if (seen.has(key)) continue;
          seen.add(key);
          combos.push({
            key,
            label: `${m.className} - ${m.shift} - ${sec}`,
            className: m.className,
            shift: m.shift,
            section: sec,
            groups: grps,
          });
        }
      }
      return combos;
    }

    const classes = masterConfig.classes.length ? masterConfig.classes : ['Six'];
    const shifts = masterConfig.shifts.length ? masterConfig.shifts : ['Day'];
    const sections = masterConfig.sections.length ? masterConfig.sections : ['A'];
    for (const c of classes) {
      const grps = isJuniorCommonGroupClass(c)
        ? [commonGroupLabel]
        : isSeniorStreamClass(c)
          ? SENIOR_STREAM_GROUPS
          : masterConfig.groups.length
            ? masterConfig.groups
            : [commonGroupLabel];
      for (const sh of shifts) {
        for (const sec of sections) {
          const key = `${c}|||${sh}|||${sec}`;
          if (seen.has(key)) continue;
          seen.add(key);
          combos.push({
            key,
            label: `${c} - ${sh} - ${sec}`,
            className: c,
            shift: sh,
            section: sec,
            groups: grps,
          });
        }
      }
    }
    return combos;
  }, [academicYear, commonGroupLabel, department, mappingsConfig, masterConfig, session]);

  // Auto-select valid first combo if missing
  useEffect(() => {
    if (classShiftSectionCombos.length === 0) return;
    if (!classShiftSectionCombos.some((c) => c.key === comboKey)) {
      setComboKey(classShiftSectionCombos[0].key);
    }
  }, [classShiftSectionCombos, comboKey]);

  const selectedCombo = useMemo(
    () => classShiftSectionCombos.find((c) => c.key === comboKey) || null,
    [classShiftSectionCombos, comboKey]
  );

  const availableGroups = useMemo(() => {
    if (!selectedCombo) return [];
    if (isJuniorCommonGroupClass(selectedCombo.className)) {
      return [commonGroupLabel];
    }
    if (isSeniorStreamClass(selectedCombo.className)) {
      return SENIOR_STREAM_GROUPS;
    }
    const list =
      selectedCombo.groups && selectedCombo.groups.length > 0
        ? selectedCombo.groups
        : masterConfig.groups;
    return Array.from(new Set(list.length > 0 ? list : [commonGroupLabel]));
  }, [commonGroupLabel, masterConfig.groups, selectedCombo]);

  // Auto-select valid group when class changes
  useEffect(() => {
    if (availableGroups.length === 0) return;
    if (!availableGroups.includes(group)) {
      setGroup(availableGroups[0]);
    }
  }, [availableGroups, group]);

  const availableCategories = useMemo(() => {
    const raw =
      masterConfig.studentCategories && masterConfig.studentCategories.length > 0
        ? masterConfig.studentCategories
        : DEFAULT_CATEGORIES;
    return Array.from(new Set(raw));
  }, [masterConfig.studentCategories]);

  // Persist user's last placement & mode
  useEffect(() => {
    saveDefaults(institute.id, {
      academicYear,
      session,
      department,
      comboKey,
      group,
      category,
      idMode,
      entryMode,
    });
  }, [institute.id, academicYear, session, department, comboKey, group, category, idMode, entryMode]);

  // Existing roster metrics for selected class
  const existingClassStudents = useMemo(() => {
    if (!selectedCombo) return [];
    return students.filter(
      (s) =>
        s.academicYear === academicYear &&
        s.department === department &&
        s.className === selectedCombo.className &&
        s.shift === selectedCombo.shift &&
        s.section === selectedCombo.section
    );
  }, [academicYear, department, selectedCombo, students]);

  const existingClassRolls = useMemo(() => {
    return new Set(existingClassStudents.map((s) => s.roll.trim()).filter(Boolean));
  }, [existingClassStudents]);

  const nextAvailableRollNum = useMemo(() => {
    let maxRoll = 0;
    for (const s of existingClassStudents) {
      const n = parseInt((s.roll || '').replace(/\D/g, ''), 10);
      if (Number.isFinite(n) && n > maxRoll) maxRoll = n;
    }
    return maxRoll + 1;
  }, [existingClassStudents]);

  const existingCodes = useMemo(
    () => new Set(students.map((s) => s.studentCode.trim()).filter(Boolean)),
    [students]
  );

  // Draft rows & UI state
  const [rows, setRows] = useState<DraftStudentRow[]>(() => [
    createEmptyRow(0, ''),
    createEmptyRow(1, ''),
    createEmptyRow(2, ''),
  ]);
  const [importRows, setImportRows] = useState<DraftStudentRow[]>([]);
  const [importFileName, setImportFileName] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [showBnInlineEdit, setShowBnInlineEdit] = useState<Record<string, boolean>>({});
  const [photoBusyId, setPhotoBusyId] = useState<string | null>(null);
  const [sendSms, setSendSms] = useState(false);
  const [showShortcutTip, setShowShortcutTip] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

  // Keep blank rows' rolls auto-synced when class changes (only if row is still completely blank)
  const prevClassKeyRef = useRef<string>('');
  useEffect(() => {
    const classKey = `${academicYear}|${department}|${comboKey}`;
    if (prevClassKeyRef.current === classKey) return;
    prevClassKeyRef.current = classKey;
    setRows((prev) => {
      const allBlank = prev.every(isRowBlank);
      if (!allBlank) return prev;
      return prev.map((r, idx) => ({
        ...r,
        roll: String(nextAvailableRollNum + idx),
      }));
    });
  }, [academicYear, department, comboKey, nextAvailableRollNum]);

  const activeList = entryMode === 'import' ? importRows : rows;

  const autoPreviewCodes = useMemo(() => {
    const used = new Set(existingCodes);
    const list: string[] = [];
    for (let i = 0; i < Math.max(activeList.length, 1); i += 1) {
      const code = generateNextSixDigitStudentCode(academicYear || '2026', used);
      used.add(code);
      list.push(code);
    }
    return list;
  }, [academicYear, activeList.length, existingCodes]);

  const disallowDuplicateRoll = (masterConfig.generalConfig?.duplicateRollAllow || 'no') === 'no';

  // Live per-row validation
  const computeIssuesForList = useCallback(
    (list: DraftStudentRow[], useCustomId: boolean): Map<string, RowValidationIssue> => {
      const map = new Map<string, RowValidationIssue>();
      const batchRolls = new Map<string, number>();
      const batchCodes = new Map<string, number>();

      for (const r of list) {
        if (isRowBlank(r)) continue;
        const roll = r.roll.trim();
        if (roll) batchRolls.set(roll, (batchRolls.get(roll) || 0) + 1);
        const code = r.studentCode.trim();
        if (useCustomId && code) batchCodes.set(code, (batchCodes.get(code) || 0) + 1);
      }

      for (const r of list) {
        const blank = isRowBlank(r);
        if (blank) {
          map.set(r.tempId, { messages: [], isEmpty: true, isComplete: false });
          continue;
        }
        const issue: RowValidationIssue = {
          messages: [],
          isEmpty: false,
          isComplete: true,
        };

        const roll = r.roll.trim();
        if (!roll) {
          issue.roll = tx('Required', 'আবশ্যক');
          issue.isComplete = false;
        } else if (!/^\d+$/.test(roll)) {
          issue.roll = tx('Digits only', 'শুধু সংখ্যা');
          issue.messages.push(tx('Roll must contain digits only.', 'রোলে শুধু সংখ্যা দিন।'));
          issue.isComplete = false;
        } else if (disallowDuplicateRoll && existingClassRolls.has(roll)) {
          issue.roll = tx('Already exists', 'ইতিমধ্যে আছে');
          issue.messages.push(
            tx(`Roll ${roll} already exists in this class.`, `রোল ${roll} এই শ্রেণিতে আগে থেকেই আছে।`)
          );
          issue.isComplete = false;
        } else if (disallowDuplicateRoll && (batchRolls.get(roll) || 0) > 1) {
          issue.roll = tx('Duplicate', 'ডুপ্লিকেট');
          issue.messages.push(
            tx(`Duplicate roll ${roll} in batch.`, `তালিকায় রোল ${roll} একাধিকবার আছে।`)
          );
          issue.isComplete = false;
        }

        const code = r.studentCode.trim();
        if (useCustomId && code) {
          if (!isValidSixDigitStudentCode(code)) {
            issue.studentCode = tx('6 digits', '৬ সংখ্যা');
            issue.messages.push(tx('Student ID must be 6 digits.', 'আইডি অবশ্যই ৬ সংখ্যার হতে হবে।'));
            issue.isComplete = false;
          } else if (existingCodes.has(code)) {
            issue.studentCode = tx('Used', 'ব্যবহৃত');
            issue.messages.push(
              tx(`Student ID ${code} already exists.`, `আইডি ${code} ইতিমধ্যে ব্যবহৃত।`)
            );
            issue.isComplete = false;
          } else if ((batchCodes.get(code) || 0) > 1) {
            issue.studentCode = tx('Duplicate', 'ডুপ্লিকেট');
            issue.messages.push(
              tx(`Duplicate Student ID ${code}.`, `আইডি ${code} একাধিকবার আছে।`)
            );
            issue.isComplete = false;
          }
        }

        if (!r.name.trim()) {
          issue.name = tx('Required', 'আবশ্যক');
          issue.isComplete = false;
        } else if (hasDigitsInName(r.name)) {
          issue.name = tx('No numbers', 'সংখ্যা নয়');
          issue.messages.push(tx('Student name cannot contain numbers.', 'নামে সংখ্যা ব্যবহার করা যাবে না।'));
          issue.isComplete = false;
        }

        if (!r.fatherName.trim()) {
          issue.fatherName = tx('Required', 'আবশ্যক');
          issue.isComplete = false;
        } else if (hasDigitsInName(r.fatherName)) {
          issue.fatherName = tx('No numbers', 'সংখ্যা নয়');
          issue.messages.push(tx("Father's name cannot contain numbers.", 'পিতার নামে সংখ্যা নয়।'));
          issue.isComplete = false;
        }

        if (!r.motherName.trim()) {
          issue.motherName = tx('Required', 'আবশ্যক');
          issue.isComplete = false;
        } else if (hasDigitsInName(r.motherName)) {
          issue.motherName = tx('No numbers', 'সংখ্যা নয়');
          issue.messages.push(tx("Mother's name cannot contain numbers.", 'মাতার নামে সংখ্যা নয়।'));
          issue.isComplete = false;
        }

        if (r.gender !== 'Male' && r.gender !== 'Female') {
          issue.gender = tx('Required', 'আবশ্যক');
          issue.isComplete = false;
        }

        if (!r.religion) {
          issue.religion = tx('Required', 'আবশ্যক');
          issue.isComplete = false;
        }

        const phone = r.guardianPhone.trim();
        if (!phone) {
          issue.guardianPhone = tx('Required', 'আবশ্যক');
          issue.isComplete = false;
        } else if (!isValidPhone11(phone)) {
          issue.guardianPhone = tx('11 digits', '১১ সংখ্যা');
          issue.messages.push(tx('Mobile must be 11 digits.', 'মোবাইল নম্বর ১১ সংখ্যার হতে হবে।'));
          issue.isComplete = false;
        }

        const nid = r.birthRegNo.trim();
        if (nid && !/^\d{17}$/.test(nid)) {
          issue.birthRegNo = tx('17 digits', '১৭ সংখ্যা');
          issue.messages.push(tx('NID / Birth Reg must be 17 digits.', 'NID/জন্ম নিবন্ধন ১৭ সংখ্যার হবে।'));
          issue.isComplete = false;
        }

        map.set(r.tempId, issue);
      }
      return map;
    },
    [disallowDuplicateRoll, existingClassRolls, existingCodes, tx]
  );

  const manualIssues = useMemo(
    () => computeIssuesForList(rows, idMode === 'custom'),
    [computeIssuesForList, idMode, rows]
  );

  const importIssues = useMemo(
    () => computeIssuesForList(importRows, true),
    [computeIssuesForList, importRows]
  );

  const currentIssues = entryMode === 'import' ? importIssues : manualIssues;

  const summaryStats = useMemo(() => {
    let filled = 0;
    let ready = 0;
    let invalid = 0;
    for (const r of activeList) {
      const iss = currentIssues.get(r.tempId);
      if (!iss || iss.isEmpty) continue;
      filled += 1;
      if (iss.isComplete) ready += 1;
      else invalid += 1;
    }
    return { filled, ready, invalid };
  }, [activeList, currentIssues]);

  // Row manipulators
  const getNextDraftRoll = (currentRows: DraftStudentRow[]): string => {
    let maxRoll = nextAvailableRollNum - 1;
    for (const r of currentRows) {
      const n = parseInt((r.roll || '').replace(/\D/g, ''), 10);
      if (Number.isFinite(n) && n > maxRoll) maxRoll = n;
    }
    return String(maxRoll + 1);
  };

  const updateRow = (tempId: string, patch: Partial<DraftStudentRow>) => {
    if (entryMode === 'import') {
      setImportRows((prev) => prev.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r)));
    } else {
      setRows((prev) => prev.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r)));
    }
  };

  const addRows = useCallback(
    (count = 1) => {
      setRows((prev) => {
        const next = [...prev];
        for (let i = 0; i < count; i += 1) {
          const nextRoll = getNextDraftRoll(next);
          next.push(createEmptyRow(next.length, nextRoll));
        }
        return next;
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nextAvailableRollNum]
  );

  const removeRow = (tempId: string) => {
    if (entryMode === 'import') {
      setImportRows((prev) => prev.filter((r) => r.tempId !== tempId));
      return;
    }
    setRows((prev) => {
      if (prev.length <= 1) return [createEmptyRow(0, String(nextAvailableRollNum))];
      return prev.filter((r) => r.tempId !== tempId);
    });
  };

  const handleResetBlankRolls = () => {
    setRows((prev) => prev.map((r, idx) => ({ ...r, roll: String(nextAvailableRollNum + idx) })));
  };

  const handleUploadPhoto = async (tempId: string, file: File | null) => {
    if (!file) return;
    setPhotoBusyId(tempId);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, {
        maxDimension: 200,
        maxChars: 24000,
      });
      updateRow(tempId, { photoUrl: dataUrl });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Could not process student photo.', 'ছবি প্রসেস করা যায়নি।'),
      });
    } finally {
      setPhotoBusyId(null);
    }
  };

  const buildRecordsFromDrafts = (
    drafts: DraftStudentRow[],
    useCustomId: boolean
  ): StudentRecord[] => {
    const today = new Date().toISOString().slice(0, 10);
    const used = new Set(existingCodes);
    for (const d of drafts) {
      const raw = d.studentCode.trim();
      if (raw && useCustomId) used.add(raw);
    }

    return drafts.map((d, idx) => {
      const manual = d.studentCode.trim();
      let finalCode: string;
      if (useCustomId && manual) {
        finalCode = manual;
      } else {
        finalCode = generateNextSixDigitStudentCode(academicYear, used);
        used.add(finalCode);
      }
      const cleanName = d.name.trim();
      const father = d.fatherName.trim();
      const mother = d.motherName.trim();
      const gender: StudentGender = d.gender === 'Female' ? 'Female' : 'Male';
      const religion: StudentReligion =
        d.religion === 'Hinduism' || d.religion === 'Christianity' || d.religion === 'Buddhism'
          ? d.religion
          : 'Islam';

      const record: StudentRecord = {
        id: `stu_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        studentCode: finalCode,
        roll: d.roll.trim(),
        name: cleanName,
        nameBn: (d.nameBnManual ?? '').trim() || transliterateEnToBn(cleanName),
        fatherName: father,
        fatherNameBn: (d.fatherNameBnManual ?? '').trim() || transliterateEnToBn(father),
        motherName: mother,
        motherNameBn: (d.motherNameBnManual ?? '').trim() || transliterateEnToBn(mother),
        dateOfBirth: d.dateOfBirth || '',
        gender,
        religion,
        category: normalizeCategory(category),
        academicYear,
        session,
        department,
        className: selectedCombo?.className || masterConfig.classes[0] || 'Six',
        shift: selectedCombo?.shift || masterConfig.shifts[0] || 'Day',
        section: selectedCombo?.section || masterConfig.sections[0] || 'A',
        group: group || commonGroupLabel,
        guardianName: father || mother,
        guardianPhone: d.guardianPhone.trim(),
        birthRegNo: d.birthRegNo.trim(),
        presentAddress: d.presentAddress.trim(),
        admissionDate: today,
        status: 'active',
      };
      if (d.photoUrl) {
        record.photoUrl = d.photoUrl;
      }
      return record;
    });
  };

  const placementReady = Boolean(
    academicYear && session && department && selectedCombo && group && category
  );

  const handleSaveBatch = async (addAnotherAfterSave = false) => {
    if (!canEdit || saving) return;
    if (!placementReady || !selectedCombo) {
      setShowPlacementEditor(true);
      setFeedback({
        type: 'error',
        text: tx(
          'Please select Academic Year, Session, Department, Class-Shift-Section, Group, and Category.',
          'অনুগ্রহ করে শিক্ষাবর্ষ, সেশন, বিভাগ, শ্রেণি-শিফট-শাখা, গ্রুপ ও ক্যাটাগরি নির্বাচন করুন।'
        ),
      });
      return;
    }

    const filledDrafts = activeList.filter((r) => !isRowBlank(r));
    if (filledDrafts.length === 0) {
      setFeedback({
        type: 'error',
        text: tx('Please enter at least one student.', 'অন্তত একজন শিক্ষার্থীর তথ্য লিখুন।'),
      });
      return;
    }

    const useCustom = entryMode === 'import' ? true : idMode === 'custom';
    const issues = computeIssuesForList(filledDrafts, useCustom);
    const badRowIdx = filledDrafts.findIndex((r) => !issues.get(r.tempId)?.isComplete);
    if (badRowIdx >= 0) {
      const badRow = filledDrafts[badRowIdx];
      const badIssue = issues.get(badRow.tempId);
      const firstMsg =
        badIssue?.messages[0] ||
        tx(
          'Please fill all required (*) fields highlighted in red.',
          'লাল চিহ্নিত বাধ্যতামূলক (*) ঘরগুলো সঠিকভাবে পূরণ করুন।'
        );
      setFeedback({
        type: 'error',
        text: `${badRow.name.trim() || `#${badRowIdx + 1}`}: ${firstMsg}`,
      });
      return;
    }

    const records = buildRecordsFromDrafts(filledDrafts, useCustom);
    setSaving(true);
    setFeedback(null);
    try {
      const { allStudents, nextStats } = await enrollStudentsBatch(institute, currentUid, records);
      onEnrolled(allStudents, nextStats);

      let smsNote = '';
      if (sendSms) {
        const phones = records.map((r) => r.guardianPhone).filter((p) => p.length >= 6);
        if (phones.length > 0) {
          try {
            await dispatchSmsCampaign({
              institute,
              uid: currentUid,
              yearId: academicYear,
              channel: institute.smsBalanceNonMasking > 0 ? 'non-masking' : 'masking',
              audienceLabel: `Enrollment · ${selectedCombo.className} (${selectedCombo.section})`,
              phones,
              message: `Welcome to ${institute.name}. Enrollment completed for ${selectedCombo.className} (${selectedCombo.section}), Session ${session}.`,
            });
            smsNote = tx(' SMS queued.', ' SMS পাঠানো হয়েছে।');
          } catch (smsErr) {
            smsNote =
              smsErr instanceof Error
                ? ` (${smsErr.message})`
                : tx(' (SMS could not be queued.)', ' (SMS পাঠানো যায়নি।)');
          }
        }
      }

      // Compute next roll strictly from newly saved list
      const updatedMax = allStudents
        .filter(
          (s) =>
            s.academicYear === academicYear &&
            s.department === department &&
            s.className === selectedCombo.className &&
            s.shift === selectedCombo.shift &&
            s.section === selectedCombo.section
        )
        .reduce((acc, s) => Math.max(acc, parseInt((s.roll || '').replace(/\D/g, ''), 10) || 0), 0);

      if (entryMode === 'import') {
        setImportRows([]);
        setImportFileName('');
      } else if (addAnotherAfterSave) {
        setRows([createEmptyRow(0, String(updatedMax + 1))]);
      } else {
        setRows([
          createEmptyRow(0, String(updatedMax + 1)),
          createEmptyRow(1, String(updatedMax + 2)),
          createEmptyRow(2, String(updatedMax + 3)),
        ]);
      }

      setFeedback({
        type: 'success',
        text:
          tx(
            `Enrolled ${records.length.toLocaleString('en-US')} student(s) into ${selectedCombo.label}. Next roll: ${updatedMax + 1}.`,
            `${records.length.toLocaleString('en-US')} জন শিক্ষার্থীকে ${selectedCombo.label}-এ সফলভাবে ভর্তি করা হয়েছে। পরবর্তী রোল: ${updatedMax + 1}।`
          ) + smsNote,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Failed to enroll students.', 'শিক্ষার্থী ভর্তি করা যায়নি।'),
      });
    } finally {
      setSaving(false);
    }
  };

  // Keyboard shortcuts: Ctrl/Cmd+Enter saves, Alt+N adds a row
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && summaryStats.ready > 0 && !saving) {
        e.preventDefault();
        void handleSaveBatch(false);
      } else if (e.altKey && (e.key === 'n' || e.key === 'N') && entryMode !== 'import') {
        e.preventDefault();
        addRows(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Tab/Enter spreadsheet cell movement
  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const form = formRef.current;
    if (!form) return;
    const inputs = Array.from(
      form.querySelectorAll<HTMLElement>('[data-grid-cell="1"]:not([disabled])')
    );
    const idx = inputs.indexOf(e.currentTarget);
    if (idx >= 0 && idx + 1 < inputs.length) {
      inputs[idx + 1].focus();
    } else if (entryMode === 'quick') {
      addRows(1);
    }
  };

  // Excel (.xlsx) & CSV Template Downloads
  const handleDownloadXlsxTemplate = () => {
    const data = [
      {
        StudentID: '',
        Roll: nextAvailableRollNum,
        Name: 'Abdullah Al Mamun',
        FatherName: 'Md. Rafiqul Islam',
        MotherName: 'Mst. Amena Begum',
        Mobile: '01711000111',
        Gender: 'Male',
        Religion: 'Islam',
        DateOfBirth: '2012-03-14',
        BirthRegNo: '',
        Address: 'Kamalnagar, Lakshmipur',
      },
      {
        StudentID: '',
        Roll: nextAvailableRollNum + 1,
        Name: 'Nusrat Jahan',
        FatherName: 'Md. Kamal Uddin',
        MotherName: 'Mst. Nasima Akter',
        Mobile: '01811000222',
        Gender: 'Female',
        Religion: 'Islam',
        DateOfBirth: '2012-07-21',
        BirthRegNo: '',
        Address: 'Karunanagar',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(data);
    ws['!cols'] = [
      { wch: 11 },
      { wch: 6 },
      { wch: 22 },
      { wch: 22 },
      { wch: 22 },
      { wch: 14 },
      { wch: 9 },
      { wch: 11 },
      { wch: 13 },
      { wch: 19 },
      { wch: 22 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Students');
    XLSX.writeFile(wb, `Student_Enrollment_Template_${selectedCombo?.className || 'Class'}.xlsx`);
  };

  const handleDownloadCsvTemplate = () => {
    const header =
      'StudentID,Roll,Name,FatherName,MotherName,Mobile,Gender,Religion,DateOfBirth,BirthRegNo,Address\n';
    const sample =
      `,${nextAvailableRollNum},Abdullah Al Mamun,Md. Rafiqul Islam,Mst. Amena Begum,01711000111,Male,Islam,2012-03-14,,Dhaka\n` +
      `,${nextAvailableRollNum + 1},Nusrat Jahan,Md. Kamal Uddin,Mst. Nasima Akter,01811000222,Female,Islam,2012-07-21,,Chattogram\n`;
    const blob = new Blob(['\uFEFF' + header + sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Student_Enrollment_Template_${selectedCombo?.className || 'Class'}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canEdit) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    setImportFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const sheetName = wb.SheetNames[0];
      if (!sheetName) {
        throw new Error(tx('No sheet found in the file.', 'ফাইলে কোনো শিট পাওয়া যায়নি।'));
      }
      const ws = wb.Sheets[sheetName];
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
      if (json.length === 0) {
        throw new Error(
          tx('File has no student rows to import.', 'ফাইলে ইমপোর্ট করার মতো কোনো শিক্ষার্থীর তথ্য নেই।')
        );
      }

      const pick = (obj: Record<string, unknown>, keys: string[]): unknown => {
        const lowerMap = new Map<string, unknown>();
        for (const [k, v] of Object.entries(obj)) {
          lowerMap.set(k.toLowerCase().replace(/[^a-z0-9]/g, ''), v);
        }
        for (const key of keys) {
          const norm = key.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (lowerMap.has(norm)) return lowerMap.get(norm);
        }
        return '';
      };

      const parsed: DraftStudentRow[] = [];
      json.forEach((rawRow, idx) => {
        const name = sanitizeNameOnly(
          String(pick(rawRow, ['name', 'studentname', 'fullname', 'নাম']))
        ).trim();
        if (!name) return;
        const rawCode = String(pick(rawRow, ['studentid', 'studentcode', 'id', 'code']) || '')
          .replace(/\D/g, '')
          .slice(0, 6);
        const rawRoll = sanitizeDigitsOnly(
          String(pick(rawRow, ['roll', 'classroll', 'rollno', 'রোল']) || '')
        );
        const father = sanitizeNameOnly(
          String(pick(rawRow, ['fathername', 'fathersname', 'father', 'পিতারনাম']) || '')
        ).trim();
        const mother = sanitizeNameOnly(
          String(pick(rawRow, ['mothername', 'mothersname', 'mother', 'মাতারনাম']) || '')
        ).trim();
        const mobile = String(
          pick(rawRow, ['mobile', 'phone', 'guardianphone', 'guardianmobile', 'মোবাইল']) || ''
        )
          .replace(/\D/g, '')
          .slice(0, 11);
        const gender =
          normalizeGender(String(pick(rawRow, ['gender', 'sex', 'লিঙ্গ']) || '')) || 'Male';
        const religion =
          normalizeReligion(String(pick(rawRow, ['religion', 'ধর্ম']) || '')) || 'Islam';
        const dob = normalizeExcelDate(
          pick(rawRow, ['dateofbirth', 'dob', 'birthdate', 'জন্মতারিখ'])
        );
        const nid = String(pick(rawRow, ['birthregno', 'birthreg', 'nid', 'জন্মনিবন্ধন']) || '')
          .replace(/\D/g, '')
          .slice(0, 17);
        const address = String(
          pick(rawRow, ['address', 'presentaddress', 'village', 'ঠিকানা']) || ''
        ).trim();

        parsed.push({
          tempId: `imp_${idx}_${Date.now()}`,
          studentCode: rawCode,
          roll: rawRoll || String(nextAvailableRollNum + parsed.length),
          name,
          fatherName: father,
          motherName: mother,
          dateOfBirth: dob,
          gender,
          religion,
          birthRegNo: nid,
          guardianPhone: mobile,
          presentAddress: address,
        });
      });

      if (parsed.length === 0) {
        throw new Error(
          tx(
            'Could not find a "Name" column with student names.',
            'ফাইলে "Name" কলামে কোনো শিক্ষার্থীর নাম পাওয়া যায়নি।'
          )
        );
      }

      setImportRows(parsed);
      setFeedback({
        type: 'success',
        text: tx(
          `Loaded ${parsed.length} row(s) from "${file.name}". Review any red cells and click Import.`,
          `"${file.name}" থেকে ${parsed.length} জন শিক্ষার্থীর তথ্য লোড হয়েছে। লাল চিহ্নিত ঘর থাকলে ঠিক করে ইমপোর্ট করুন।`
        ),
      });
    } catch (err) {
      setImportError(
        err instanceof Error
          ? err.message
          : tx('Could not read file.', 'ফাইলটি পড়া যায়নি।')
      );
      setImportRows([]);
    }
  };

  const remainingQuota = Math.max(0, institute.studentLimit - existingStudentsCount);

  return (
    <div className="space-y-4 pb-6">
      {/* Header + 3 Mode Switcher Tabs */}
      <div className="bg-white border border-[#b9ddd5] rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-white shadow-xs"
              style={{ background: 'linear-gradient(135deg, #03312f, #0f8f7f)' }}
            >
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-bold text-[#12343a] leading-tight">
                {tx('Student Registration & Enrollment', 'শিক্ষার্থী রেজিস্ট্রেশন ও ভর্তি')}
              </h1>
              <p className="text-xs text-[#64748b] mt-0.5">
                {tx(
                  'Fast Excel-style batch entry, detailed form with photo, or direct Excel (.xlsx) / CSV import.',
                  'দ্রুত এক্সেল-স্টাইল টেবিল, ছবি সহ বিস্তারিত ফর্ম, অথবা সরাসরি Excel (.xlsx) / CSV ইমপোর্ট।'
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 3 Mode Tabs */}
            <div className="inline-flex bg-[#eef8f5] p-1 rounded-xl border border-[#b9ddd5]">
              {(
                [
                  { id: 'quick', icon: Table2, en: 'Quick Grid', bn: 'দ্রুত টেবিল' },
                  { id: 'form', icon: UserPlus, en: 'Detailed Form', bn: 'একক ফর্ম' },
                  { id: 'import', icon: FileSpreadsheet, en: 'Excel / CSV', bn: 'Excel / CSV' },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                const active = entryMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setEntryMode(m.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-white text-[#075a54] shadow-xs border border-[#b9ddd5]'
                        : 'text-[#475569] hover:text-[#075a54]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tx(m.en, m.bn)}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowShortcutTip((v) => !v)}
              title={tx('Keyboard shortcuts', 'কীবোর্ড শর্টকাট')}
              className={`h-9 w-9 inline-flex items-center justify-center rounded-xl border cursor-pointer transition-colors ${
                showShortcutTip
                  ? 'bg-[#075a54] border-[#075a54] text-white'
                  : 'bg-white border-[#b9ddd5] text-[#075a54] hover:bg-[#eef8f5]'
              }`}
            >
              <Keyboard className="w-4 h-4" />
            </button>
          </div>
        </div>

        <AnimatePresence>
          {showShortcutTip && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              className="bg-[#f4fbf9] border border-[#b9ddd5] rounded-xl px-3.5 py-2.5 text-[11px] text-[#12343a] flex flex-wrap items-center gap-x-5 gap-y-1.5"
            >
              <span>
                <kbd className="px-1.5 py-0.5 bg-white border border-[#b9ddd5] rounded font-mono-num text-[10px] font-bold">
                  Tab / Enter
                </kbd>{' '}
                {tx('Next cell', 'পরের ঘর')}
              </span>
              <span>
                <kbd className="px-1.5 py-0.5 bg-white border border-[#b9ddd5] rounded font-mono-num text-[10px] font-bold">
                  Alt + N
                </kbd>{' '}
                {tx('Add student row', 'নতুন সারি যোগ')}
              </span>
              <span>
                <kbd className="px-1.5 py-0.5 bg-white border border-[#b9ddd5] rounded font-mono-num text-[10px] font-bold">
                  Ctrl + Enter
                </kbd>{' '}
                {tx('Save ready students', 'সব সেভ করুন')}
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Compact Sticky Placement Summary Strip */}
        <div className="bg-[#eef8f5]/80 border border-[#b9ddd5] rounded-xl p-2.5 sm:p-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-lg bg-[#075a54] text-white font-semibold">
                {selectedCombo ? selectedCombo.label : tx('Select Class', 'শ্রেণি বাছুন')}
              </span>
              <span className="px-2 py-1 rounded-lg bg-white border border-[#b9ddd5] text-[#12343a] font-medium">
                {academicYear} · {session} · {department}
              </span>
              <span className="px-2 py-1 rounded-lg bg-white border border-[#b9ddd5] text-[#12343a] font-medium">
                {group || commonGroupLabel} · {category}
              </span>
              <span className="px-2 py-1 rounded-lg bg-white border border-[#b9ddd5] font-mono-num text-[#075a54] font-semibold">
                {tx('Enrolled', 'ভর্তি')}: {existingClassStudents.length}
              </span>
              <span className="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 font-mono-num text-emerald-800 font-semibold">
                {tx('Next Roll', 'পরবর্তী রোল')}: {nextAvailableRollNum}
              </span>
              <span className="px-2 py-1 rounded-lg bg-white border border-[#b9ddd5] font-mono-num text-[#475569]">
                {tx('Seats Left', 'বাকি আসন')}: {remainingQuota.toLocaleString('en-US')}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {entryMode !== 'import' && (
                <div className="inline-flex bg-white border border-[#b9ddd5] rounded-lg p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setIdMode('auto')}
                    className={`px-2 py-1 rounded-md cursor-pointer ${
                      idMode === 'auto' ? 'bg-[#0f8f7f] text-white' : 'text-[#475569]'
                    }`}
                  >
                    {tx('Auto ID', 'অটো আইডি')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIdMode('custom')}
                    className={`px-2 py-1 rounded-md cursor-pointer ${
                      idMode === 'custom' ? 'bg-[#0f8f7f] text-white' : 'text-[#475569]'
                    }`}
                  >
                    {tx('Custom ID', 'কাস্টম')}
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowPlacementEditor((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#b9ddd5] text-xs font-semibold text-[#075a54] hover:bg-[#ddf0eb] cursor-pointer"
              >
                <span>{showPlacementEditor ? tx('Hide', 'লুকান') : tx('Change Class', 'ক্লাস বদলান')}</span>
                {showPlacementEditor ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          <AnimatePresence>
            {showPlacementEditor && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden"
              >
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-3 mt-2.5 border-t border-[#b9ddd5]/70">
                  <div>
                    <label className="block text-[10px] font-semibold text-[#475569] mb-1">
                      {tx('Academic Year', 'শিক্ষাবর্ষ')}
                    </label>
                    <select
                      value={academicYear}
                      onChange={(e) => setAcademicYear(e.target.value)}
                      className="w-full h-9 px-2 text-xs bg-white border border-[#b9ddd5] rounded-lg text-[#12343a] focus:outline-none focus:border-[#0f8f7f]"
                    >
                      {masterConfig.academicYears.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-[#475569] mb-1">
                      {tx('Session', 'সেশন')}
                    </label>
                    <select
                      value={session}
                      onChange={(e) => setSession(e.target.value)}
                      className="w-full h-9 px-2 text-xs bg-white border border-[#b9ddd5] rounded-lg text-[#12343a] focus:outline-none focus:border-[#0f8f7f]"
                    >
                      {(masterConfig.sessions.length ? masterConfig.sessions : ['N/A']).map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-[#475569] mb-1">
                      {tx('Department', 'বিভাগ')}
                    </label>
                    <select
                      value={department}
                      onChange={(e) => {
                        setDepartment(e.target.value);
                        setComboKey('');
                      }}
                      className="w-full h-9 px-2 text-xs bg-white border border-[#b9ddd5] rounded-lg text-[#12343a] focus:outline-none focus:border-[#0f8f7f]"
                    >
                      {masterConfig.departments.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-[#475569] mb-1">
                      {tx('Class-Shift-Sec', 'শ্রেণি-শিফট-শাখা')}
                    </label>
                    <select
                      value={comboKey}
                      onChange={(e) => setComboKey(e.target.value)}
                      className="w-full h-9 px-2 text-xs bg-white border border-[#b9ddd5] rounded-lg text-[#12343a] focus:outline-none focus:border-[#0f8f7f]"
                    >
                      {classShiftSectionCombos.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-[#475569] mb-1">
                      {tx('Group', 'গ্রুপ')}
                    </label>
                    <select
                      value={group}
                      onChange={(e) => setGroup(e.target.value)}
                      className="w-full h-9 px-2 text-xs bg-white border border-[#b9ddd5] rounded-lg text-[#12343a] focus:outline-none focus:border-[#0f8f7f]"
                    >
                      {availableGroups.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-[#475569] mb-1">
                      {tx('Category', 'ক্যাটাগরি')}
                    </label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full h-9 px-2 text-xs bg-white border border-[#b9ddd5] rounded-lg text-[#12343a] focus:outline-none focus:border-[#0f8f7f]"
                    >
                      {availableCategories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Feedback Banner */}
      <AnimatePresence>
        {feedback && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="shrink-0 opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Form */}
      <form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
          void handleSaveBatch(false);
        }}
      >
        {/* MODE 1: QUICK EXCEL-STYLE SPREADSHEET GRID */}
        {entryMode === 'quick' && (
          <div className="bg-white border border-[#b9ddd5] rounded-2xl overflow-hidden shadow-2xs">
            <div className="px-4 py-2.5 bg-[#f4fbf9] border-b border-[#b9ddd5] flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#12343a]">
                {tx('Fast Batch Table', 'দ্রুত ব্যাচ টেবিল')} ·{' '}
                <span className="text-[#0f8f7f]">
                  {rows.length} {tx('row(s)', 'টি সারি')}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleResetBlankRolls}
                  className="px-2.5 py-1 text-[11px] font-semibold text-[#475569] bg-white border border-[#b9ddd5] hover:bg-[#eef8f5] rounded-lg cursor-pointer"
                >
                  {tx('Auto-Fill Rolls', 'রোল অটো-ফিল')}
                </button>
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => addRows(1)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#075a54] bg-[#eef8f5] border border-[#b9ddd5] hover:bg-[#ddf0eb] rounded-lg cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tx('1 Row', '১ সারি')}</span>
                </button>
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => addRows(5)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#0f8f7f] hover:bg-[#075a54] rounded-lg cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tx('+5 Rows', '+৫ সারি')}</span>
                </button>
              </div>
            </div>

            {/* Desktop Excel-style table */}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#075a54] text-white text-[11px] font-semibold">
                    <th className="py-2 px-2 text-center w-9 border-r border-white/15">#</th>
                    <th className="py-2 px-2 w-[70px] border-r border-white/15">
                      {tx('Roll *', 'রোল *')}
                    </th>
                    {idMode === 'custom' && (
                      <th className="py-2 px-2 w-[92px] border-r border-white/15">
                        {tx('Student ID', 'আইডি')}
                      </th>
                    )}
                    <th className="py-2 px-2 min-w-[180px] border-r border-white/15">
                      {tx('Student Name *', 'শিক্ষার্থীর নাম *')}
                    </th>
                    <th className="py-2 px-2 min-w-[160px] border-r border-white/15">
                      {tx("Father's Name *", 'পিতার নাম *')}
                    </th>
                    <th className="py-2 px-2 min-w-[160px] border-r border-white/15">
                      {tx("Mother's Name *", 'মাতার নাম *')}
                    </th>
                    <th className="py-2 px-2 w-[124px] border-r border-white/15">
                      {tx('Mobile (11) *', 'মোবাইল *')}
                    </th>
                    <th className="py-2 px-2 w-[90px] border-r border-white/15">
                      {tx('Gender *', 'লিঙ্গ *')}
                    </th>
                    <th className="py-2 px-2 w-[104px] border-r border-white/15">
                      {tx('Religion *', 'ধর্ম *')}
                    </th>
                    <th className="py-2 px-2 w-[122px] border-r border-white/15">
                      {tx('DOB', 'জন্মতারিখ')}
                    </th>
                    <th className="py-2 px-2 w-[40px] text-center" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#b9ddd5]/60">
                  {rows.map((row, idx) => {
                    const iss = manualIssues.get(row.tempId);
                    const hasErr = Boolean(iss && !iss.isEmpty && !iss.isComplete);
                    const bnPreview = (row.nameBnManual ?? '').trim() || transliterateEnToBn(row.name);
                    return (
                      <tr
                        key={row.tempId}
                        className={
                          hasErr
                            ? 'bg-rose-50/40'
                            : iss?.isComplete
                              ? 'bg-emerald-50/30'
                              : idx % 2 === 1
                                ? 'bg-[#f8fcfb]'
                                : 'bg-white'
                        }
                      >
                        <td className="py-1.5 px-2 text-center font-mono-num text-[11px] font-semibold text-[#64748b] border-r border-[#b9ddd5]/50">
                          {iss?.isComplete ? (
                            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-100 text-emerald-700">
                              <Check className="w-3 h-3" />
                            </span>
                          ) : (
                            idx + 1
                          )}
                        </td>
                        <td className="py-1.5 px-1.5 border-r border-[#b9ddd5]/50 align-top">
                          <input
                            data-grid-cell="1"
                            type="text"
                            inputMode="numeric"
                            value={row.roll}
                            onKeyDown={handleGridKeyDown}
                            onChange={(e) =>
                              updateRow(row.tempId, { roll: sanitizeDigitsOnly(e.target.value) })
                            }
                            placeholder={String(nextAvailableRollNum + idx)}
                            className={`w-full h-8 px-2 font-mono-num text-xs font-semibold rounded border outline-none ${
                              iss?.roll
                                ? 'border-rose-400 bg-rose-50 text-rose-800'
                                : 'border-[#b9ddd5] bg-white focus:border-[#0f8f7f]'
                            }`}
                          />
                          {iss?.roll && (
                            <div className="text-[9.5px] text-rose-600 font-semibold mt-0.5 leading-tight">
                              {iss.roll}
                            </div>
                          )}
                        </td>
                        {idMode === 'custom' && (
                          <td className="py-1.5 px-1.5 border-r border-[#b9ddd5]/50 align-top">
                            <input
                              data-grid-cell="1"
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              value={row.studentCode}
                              onKeyDown={handleGridKeyDown}
                              onChange={(e) =>
                                updateRow(row.tempId, {
                                  studentCode: e.target.value.replace(/\D/g, '').slice(0, 6),
                                })
                              }
                              placeholder={autoPreviewCodes[idx] || '260001'}
                              className={`w-full h-8 px-2 font-mono-num text-xs rounded border outline-none ${
                                iss?.studentCode
                                  ? 'border-rose-400 bg-rose-50 text-rose-800'
                                  : 'border-[#b9ddd5] bg-white focus:border-[#0f8f7f]'
                              }`}
                            />
                            {iss?.studentCode && (
                              <div className="text-[9.5px] text-rose-600 font-semibold mt-0.5">
                                {iss.studentCode}
                              </div>
                            )}
                          </td>
                        )}
                        <td className="py-1.5 px-1.5 border-r border-[#b9ddd5]/50 align-top">
                          <input
                            data-grid-cell="1"
                            type="text"
                            value={row.name}
                            onKeyDown={handleGridKeyDown}
                            onChange={(e) =>
                              updateRow(row.tempId, { name: sanitizeNameOnly(e.target.value) })
                            }
                            placeholder={tx('Full Name', 'পূর্ণ নাম')}
                            className={`w-full h-8 px-2 text-xs font-medium rounded border outline-none ${
                              iss?.name
                                ? 'border-rose-400 bg-rose-50'
                                : 'border-[#b9ddd5] bg-white focus:border-[#0f8f7f]'
                            }`}
                          />
                          {row.name.trim() && (
                            <div className="mt-0.5 flex items-center gap-1">
                              {showBnInlineEdit[row.tempId] ? (
                                <input
                                  type="text"
                                  value={row.nameBnManual ?? bnPreview}
                                  onChange={(e) =>
                                    updateRow(row.tempId, { nameBnManual: e.target.value })
                                  }
                                  onBlur={() =>
                                    setShowBnInlineEdit((prev) => ({ ...prev, [row.tempId]: false }))
                                  }
                                  autoFocus
                                  className="w-full h-6 px-1.5 text-[10.5px] border border-[#0f8f7f] rounded bg-[#f4fbf9] text-[#075a54] outline-none"
                                />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setShowBnInlineEdit((prev) => ({ ...prev, [row.tempId]: true }))
                                  }
                                  title={tx('Click to edit Bangla spelling', 'বাংলা বানান ঠিক করতে ক্লিক করুন')}
                                  className="text-[10px] text-[#0f8f7f] hover:underline truncate cursor-pointer"
                                >
                                  {bnPreview}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-1.5 px-1.5 border-r border-[#b9ddd5]/50 align-top">
                          <input
                            data-grid-cell="1"
                            type="text"
                            value={row.fatherName}
                            onKeyDown={handleGridKeyDown}
                            onChange={(e) =>
                              updateRow(row.tempId, { fatherName: sanitizeNameOnly(e.target.value) })
                            }
                            placeholder={tx("Father's Name", 'পিতার নাম')}
                            className={`w-full h-8 px-2 text-xs rounded border outline-none ${
                              iss?.fatherName
                                ? 'border-rose-400 bg-rose-50'
                                : 'border-[#b9ddd5] bg-white focus:border-[#0f8f7f]'
                            }`}
                          />
                        </td>
                        <td className="py-1.5 px-1.5 border-r border-[#b9ddd5]/50 align-top">
                          <input
                            data-grid-cell="1"
                            type="text"
                            value={row.motherName}
                            onKeyDown={handleGridKeyDown}
                            onChange={(e) =>
                              updateRow(row.tempId, { motherName: sanitizeNameOnly(e.target.value) })
                            }
                            placeholder={tx("Mother's Name", 'মাতার নাম')}
                            className={`w-full h-8 px-2 text-xs rounded border outline-none ${
                              iss?.motherName
                                ? 'border-rose-400 bg-rose-50'
                                : 'border-[#b9ddd5] bg-white focus:border-[#0f8f7f]'
                            }`}
                          />
                        </td>
                        <td className="py-1.5 px-1.5 border-r border-[#b9ddd5]/50 align-top">
                          <input
                            data-grid-cell="1"
                            type="text"
                            inputMode="numeric"
                            maxLength={11}
                            value={row.guardianPhone}
                            onKeyDown={handleGridKeyDown}
                            onChange={(e) =>
                              updateRow(row.tempId, {
                                guardianPhone: e.target.value.replace(/\D/g, '').slice(0, 11),
                              })
                            }
                            placeholder="01XXXXXXXXX"
                            className={`w-full h-8 px-2 font-mono-num text-xs rounded border outline-none ${
                              iss?.guardianPhone
                                ? 'border-rose-400 bg-rose-50'
                                : 'border-[#b9ddd5] bg-white focus:border-[#0f8f7f]'
                            }`}
                          />
                          {iss?.guardianPhone && (
                            <div className="text-[9.5px] text-rose-600 font-semibold mt-0.5">
                              {iss.guardianPhone}
                            </div>
                          )}
                        </td>
                        <td className="py-1.5 px-1.5 border-r border-[#b9ddd5]/50 align-top">
                          <select
                            data-grid-cell="1"
                            value={row.gender}
                            onKeyDown={handleGridKeyDown}
                            onChange={(e) =>
                              updateRow(row.tempId, {
                                gender: e.target.value as '' | 'Male' | 'Female',
                              })
                            }
                            className="w-full h-8 px-1.5 text-xs border border-[#b9ddd5] rounded bg-white outline-none focus:border-[#0f8f7f]"
                          >
                            <option value="Male">{tx('Male', 'ছাত্র')}</option>
                            <option value="Female">{tx('Female', 'ছাত্রী')}</option>
                          </select>
                        </td>
                        <td className="py-1.5 px-1.5 border-r border-[#b9ddd5]/50 align-top">
                          <select
                            data-grid-cell="1"
                            value={row.religion}
                            onKeyDown={handleGridKeyDown}
                            onChange={(e) =>
                              updateRow(row.tempId, {
                                religion: e.target.value as DraftStudentRow['religion'],
                              })
                            }
                            className="w-full h-8 px-1.5 text-xs border border-[#b9ddd5] rounded bg-white outline-none focus:border-[#0f8f7f]"
                          >
                            <option value="Islam">{tx('Islam', 'ইসলাম')}</option>
                            <option value="Hinduism">{tx('Hinduism', 'হিন্দু')}</option>
                            <option value="Christianity">{tx('Christian', 'খ্রিস্টান')}</option>
                            <option value="Buddhism">{tx('Buddhism', 'বৌদ্ধ')}</option>
                          </select>
                        </td>
                        <td className="py-1.5 px-1.5 border-r border-[#b9ddd5]/50 align-top">
                          <input
                            data-grid-cell="1"
                            type="date"
                            value={row.dateOfBirth}
                            onKeyDown={handleGridKeyDown}
                            onChange={(e) => updateRow(row.tempId, { dateOfBirth: e.target.value })}
                            className="w-full h-8 px-1 text-[11px] font-mono-num border border-[#b9ddd5] rounded bg-white outline-none focus:border-[#0f8f7f]"
                          />
                        </td>
                        <td className="py-1.5 px-1 text-center align-top">
                          <button
                            type="button"
                            onClick={() => removeRow(row.tempId)}
                            title={tx('Remove row', 'সারি মুছুন')}
                            className="mt-1 p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* MODE 2: DETAILED FORM WITH LABELS, EDITABLE BANGLA NAME & PHOTO UPLOAD */}
        {entryMode === 'form' && (
          <div className="space-y-3.5">
            {rows.map((row, idx) => {
              const iss = manualIssues.get(row.tempId);
              const bnName = (row.nameBnManual ?? '').trim() || transliterateEnToBn(row.name);
              const bnFather =
                (row.fatherNameBnManual ?? '').trim() || transliterateEnToBn(row.fatherName);
              const bnMother =
                (row.motherNameBnManual ?? '').trim() || transliterateEnToBn(row.motherName);
              const isPhotoBusy = photoBusyId === row.tempId;

              return (
                <div
                  key={row.tempId}
                  className="bg-white border border-[#b9ddd5] rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4"
                >
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#b9ddd5]/60">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#eef8f5] border border-[#b9ddd5] text-[#075a54] text-xs font-bold font-mono-num">
                        #{idx + 1}
                      </span>
                      <span className="text-sm font-bold text-[#12343a]">
                        {row.name.trim() || tx('New Student', 'নতুন শিক্ষার্থী')}
                      </span>
                      {iss?.isComplete && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                          <Check className="w-3 h-3" />
                          {tx('Ready', 'প্রস্তুত')}
                        </span>
                      )}
                    </div>
                    {rows.length > 1 && canEdit && (
                      <button
                        type="button"
                        onClick={() => removeRow(row.tempId)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 px-2 py-1 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{tx('Remove', 'মুছুন')}</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col md:flex-row gap-4">
                    {/* Optional Passport Photo Upload */}
                    <div className="shrink-0 flex md:flex-col items-center gap-2 md:w-[96px]">
                      <label className="relative w-[84px] h-[98px] rounded-xl border-2 border-dashed border-[#b9ddd5] bg-[#f4fbf9] hover:border-[#0f8f7f] overflow-hidden flex flex-col items-center justify-center cursor-pointer transition-colors">
                        {isPhotoBusy ? (
                          <Loader2 className="w-5 h-5 animate-spin text-[#0f8f7f]" />
                        ) : row.photoUrl ? (
                          <img
                            src={row.photoUrl}
                            alt="Student"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <>
                            <Camera className="w-5 h-5 text-[#0f8f7f]" />
                            <span className="text-[10px] font-semibold text-[#075a54] mt-1">
                              {tx('Photo', 'ছবি')}
                            </span>
                            <span className="text-[9px] text-[#64748b]">
                              {tx('Optional', 'ঐচ্ছিক')}
                            </span>
                          </>
                        )}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          disabled={!canEdit}
                          className="hidden"
                          onChange={(e) => {
                            void handleUploadPhoto(row.tempId, e.target.files?.[0] || null);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      {row.photoUrl && (
                        <button
                          type="button"
                          onClick={() => updateRow(row.tempId, { photoUrl: undefined })}
                          className="text-[10px] font-semibold text-rose-600 hover:underline cursor-pointer"
                        >
                          {tx('Remove Photo', 'ছবি মুছুন')}
                        </button>
                      )}
                    </div>

                    {/* Explicit-Label Form Grid */}
                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                          {tx('Student ID', 'শিক্ষার্থী আইডি')}{' '}
                          <span className="text-[#0f8f7f] font-normal">
                            ({idMode === 'auto' ? tx('Auto', 'অটো') : tx('6 digits', '৬ সংখ্যা')})
                          </span>
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          disabled={!canEdit || idMode === 'auto'}
                          value={idMode === 'auto' ? autoPreviewCodes[idx] || '' : row.studentCode}
                          onChange={(e) =>
                            updateRow(row.tempId, {
                              studentCode: e.target.value.replace(/\D/g, '').slice(0, 6),
                            })
                          }
                          placeholder={autoPreviewCodes[idx] || '260001'}
                          className={`w-full h-10 px-3 text-sm font-mono-num rounded-lg border outline-none ${
                            iss?.studentCode
                              ? 'border-rose-400 bg-rose-50'
                              : idMode === 'auto'
                                ? 'bg-slate-50 border-[#b9ddd5] text-[#64748b]'
                                : 'bg-white border-[#b9ddd5] focus:border-[#0f8f7f]'
                          }`}
                        />
                        {iss?.studentCode && (
                          <div className="text-[10px] text-rose-600 font-semibold mt-0.5">
                            {iss.studentCode}
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                          {tx('Class Roll *', 'রোল নং *')}
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          disabled={!canEdit}
                          value={row.roll}
                          onChange={(e) =>
                            updateRow(row.tempId, { roll: sanitizeDigitsOnly(e.target.value) })
                          }
                          placeholder={String(nextAvailableRollNum + idx)}
                          className={`w-full h-10 px-3 text-sm font-mono-num font-bold rounded-lg border outline-none ${
                            iss?.roll
                              ? 'border-rose-400 bg-rose-50 text-rose-800'
                              : 'bg-white border-[#b9ddd5] focus:border-[#0f8f7f]'
                          }`}
                        />
                        {iss?.roll && (
                          <div className="text-[10px] text-rose-600 font-semibold mt-0.5">
                            {iss.roll}
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                          {tx('Guardian Mobile (11 digits) *', 'অভিভাবকের মোবাইল *')}
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={11}
                          disabled={!canEdit}
                          value={row.guardianPhone}
                          onChange={(e) =>
                            updateRow(row.tempId, {
                              guardianPhone: e.target.value.replace(/\D/g, '').slice(0, 11),
                            })
                          }
                          placeholder="01XXXXXXXXX"
                          className={`w-full h-10 px-3 text-sm font-mono-num rounded-lg border outline-none ${
                            iss?.guardianPhone
                              ? 'border-rose-400 bg-rose-50'
                              : 'bg-white border-[#b9ddd5] focus:border-[#0f8f7f]'
                          }`}
                        />
                        {iss?.guardianPhone && (
                          <div className="text-[10px] text-rose-600 font-semibold mt-0.5">
                            {iss.guardianPhone}
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                          {tx('Student Name (English) *', 'শিক্ষার্থীর নাম (ইংরেজি) *')}
                        </label>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={row.name}
                          onChange={(e) =>
                            updateRow(row.tempId, { name: sanitizeNameOnly(e.target.value) })
                          }
                          placeholder="e.g. Imam Hossen"
                          className={`w-full h-10 px-3 text-sm rounded-lg border outline-none ${
                            iss?.name
                              ? 'border-rose-400 bg-rose-50'
                              : 'bg-white border-[#b9ddd5] focus:border-[#0f8f7f]'
                          }`}
                        />
                        {row.name.trim() && (
                          <input
                            type="text"
                            value={row.nameBnManual ?? bnName}
                            onChange={(e) =>
                              updateRow(row.tempId, { nameBnManual: e.target.value })
                            }
                            placeholder="বাংলা নাম"
                            className="mt-1 w-full h-7 px-2 text-xs bg-[#f4fbf9] border border-[#b9ddd5]/80 rounded text-[#075a54] outline-none focus:border-[#0f8f7f]"
                          />
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                          {tx("Father's Name *", 'পিতার নাম *')}
                        </label>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={row.fatherName}
                          onChange={(e) =>
                            updateRow(row.tempId, { fatherName: sanitizeNameOnly(e.target.value) })
                          }
                          placeholder="e.g. Abul Kalam"
                          className={`w-full h-10 px-3 text-sm rounded-lg border outline-none ${
                            iss?.fatherName
                              ? 'border-rose-400 bg-rose-50'
                              : 'bg-white border-[#b9ddd5] focus:border-[#0f8f7f]'
                          }`}
                        />
                        {row.fatherName.trim() && (
                          <input
                            type="text"
                            value={row.fatherNameBnManual ?? bnFather}
                            onChange={(e) =>
                              updateRow(row.tempId, { fatherNameBnManual: e.target.value })
                            }
                            placeholder="পিতার বাংলা নাম"
                            className="mt-1 w-full h-7 px-2 text-xs bg-[#f4fbf9] border border-[#b9ddd5]/80 rounded text-[#075a54] outline-none focus:border-[#0f8f7f]"
                          />
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                          {tx("Mother's Name *", 'মাতার নাম *')}
                        </label>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={row.motherName}
                          onChange={(e) =>
                            updateRow(row.tempId, { motherName: sanitizeNameOnly(e.target.value) })
                          }
                          placeholder="e.g. Jorina Begum"
                          className={`w-full h-10 px-3 text-sm rounded-lg border outline-none ${
                            iss?.motherName
                              ? 'border-rose-400 bg-rose-50'
                              : 'bg-white border-[#b9ddd5] focus:border-[#0f8f7f]'
                          }`}
                        />
                        {row.motherName.trim() && (
                          <input
                            type="text"
                            value={row.motherNameBnManual ?? bnMother}
                            onChange={(e) =>
                              updateRow(row.tempId, { motherNameBnManual: e.target.value })
                            }
                            placeholder="মাতার বাংলা নাম"
                            className="mt-1 w-full h-7 px-2 text-xs bg-[#f4fbf9] border border-[#b9ddd5]/80 rounded text-[#075a54] outline-none focus:border-[#0f8f7f]"
                          />
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                          {tx('Gender *', 'লিঙ্গ *')}
                        </label>
                        <select
                          disabled={!canEdit}
                          value={row.gender}
                          onChange={(e) =>
                            updateRow(row.tempId, {
                              gender: e.target.value as '' | 'Male' | 'Female',
                            })
                          }
                          className="w-full h-10 px-3 text-sm bg-white border border-[#b9ddd5] rounded-lg outline-none focus:border-[#0f8f7f]"
                        >
                          <option value="Male">{tx('Male', 'ছাত্র')}</option>
                          <option value="Female">{tx('Female', 'ছাত্রী')}</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                          {tx('Religion *', 'ধর্ম *')}
                        </label>
                        <select
                          disabled={!canEdit}
                          value={row.religion}
                          onChange={(e) =>
                            updateRow(row.tempId, {
                              religion: e.target.value as DraftStudentRow['religion'],
                            })
                          }
                          className="w-full h-10 px-3 text-sm bg-white border border-[#b9ddd5] rounded-lg outline-none focus:border-[#0f8f7f]"
                        >
                          <option value="Islam">{tx('Islam', 'ইসলাম')}</option>
                          <option value="Hinduism">{tx('Hinduism', 'হিন্দু')}</option>
                          <option value="Christianity">{tx('Christianity', 'খ্রিস্টান')}</option>
                          <option value="Buddhism">{tx('Buddhism', 'বৌদ্ধ')}</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                          {tx('Date of Birth (Optional)', 'জন্মতারিখ (ঐচ্ছিক)')}
                        </label>
                        <input
                          type="date"
                          disabled={!canEdit}
                          value={row.dateOfBirth}
                          onChange={(e) => updateRow(row.tempId, { dateOfBirth: e.target.value })}
                          className="w-full h-10 px-3 text-sm font-mono-num bg-white border border-[#b9ddd5] rounded-lg outline-none focus:border-[#0f8f7f]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                          {tx('NID / Birth Reg. (17 digits)', 'এনআইডি / জন্ম নিবন্ধন')}
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={17}
                          disabled={!canEdit}
                          value={row.birthRegNo}
                          onChange={(e) =>
                            updateRow(row.tempId, {
                              birthRegNo: e.target.value.replace(/\D/g, '').slice(0, 17),
                            })
                          }
                          placeholder={tx('Optional 17 digits', 'ঐচ্ছিক ১৭ সংখ্যা')}
                          className={`w-full h-10 px-3 text-sm font-mono-num rounded-lg border outline-none ${
                            iss?.birthRegNo
                              ? 'border-rose-400 bg-rose-50'
                              : 'bg-white border-[#b9ddd5] focus:border-[#0f8f7f]'
                          }`}
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                          {tx('Present Address (Optional)', 'বর্তমান ঠিকানা (ঐচ্ছিক)')}
                        </label>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={row.presentAddress}
                          onChange={(e) =>
                            updateRow(row.tempId, { presentAddress: e.target.value })
                          }
                          placeholder={tx('Village, Post, Upazila, District', 'গ্রাম, ডাকঘর, উপজেলা, জেলা')}
                          className="w-full h-10 px-3 text-sm bg-white border border-[#b9ddd5] rounded-lg outline-none focus:border-[#0f8f7f]"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              disabled={!canEdit}
              onClick={() => addRows(1)}
              className="w-full py-2.5 border-2 border-dashed border-[#b9ddd5] hover:border-[#0f8f7f] bg-white hover:bg-[#eef8f5]/60 rounded-xl text-xs font-bold text-[#075a54] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>{tx('Add Another Student', 'আরও একজন শিক্ষার্থী যোগ করুন')}</span>
            </button>
          </div>
        )}

        {/* MODE 3: EXCEL (.XLSX / .XLS) & CSV IMPORT WITH LIVE EDITABLE VALIDATION */}
        {entryMode === 'import' && (
          <div className="bg-white border border-[#b9ddd5] rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleDownloadXlsxTemplate}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0f8f7f] hover:bg-[#075a54] rounded-lg cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>{tx('Download Excel (.xlsx) Template', 'Excel (.xlsx) টেমপ্লেট')}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadCsvTemplate}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#075a54] bg-[#eef8f5] hover:bg-[#ddf0eb] border border-[#b9ddd5] rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{tx('CSV Template', 'CSV টেমপ্লেট')}</span>
              </button>
              <label
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#12343a] bg-slate-50 border-2 border-dashed border-[#0f8f7f]/50 rounded-lg ${
                  canEdit ? 'hover:bg-[#eef8f5] cursor-pointer' : 'opacity-50 cursor-not-allowed'
                }`}
              >
                <Upload className="w-4 h-4 text-[#0f8f7f]" />
                <span>
                  {importFileName
                    ? `${tx('Loaded', 'নির্বাচিত')}: ${importFileName}`
                    : tx('Upload Excel (.xlsx/.xls) or CSV', 'Excel / CSV ফাইল আপলোড')}
                </span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv,.txt"
                  disabled={!canEdit}
                  onChange={(e) => void handleImportFile(e)}
                  className="hidden"
                />
              </label>
              {importRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setImportRows([]);
                    setImportFileName('');
                  }}
                  className="px-2.5 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                >
                  {tx('Clear List', 'তালিকা মুছুন')}
                </button>
              )}
            </div>

            {importError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{importError}</span>
              </div>
            )}

            {importRows.length > 0 && (
              <div className="overflow-x-auto border border-[#b9ddd5] rounded-xl">
                <table className="w-full min-w-[920px] text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#075a54] text-white text-[11px] font-semibold">
                      <th className="py-2 px-2 w-8 text-center">#</th>
                      <th className="py-2 px-2 w-20">{tx('Roll', 'রোল')}</th>
                      <th className="py-2 px-2 w-24">{tx('ID (opt)', 'আইডি')}</th>
                      <th className="py-2 px-2 min-w-[160px]">{tx('Name', 'নাম')}</th>
                      <th className="py-2 px-2 min-w-[140px]">{tx('Father', 'পিতা')}</th>
                      <th className="py-2 px-2 min-w-[140px]">{tx('Mother', 'মাতা')}</th>
                      <th className="py-2 px-2 w-28">{tx('Mobile', 'মোবাইল')}</th>
                      <th className="py-2 px-2 w-20">{tx('Gender', 'লিঙ্গ')}</th>
                      <th className="py-2 px-2 w-24">{tx('Religion', 'ধর্ম')}</th>
                      <th className="py-2 px-2 w-10" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#b9ddd5]/60">
                    {importRows.map((r, idx) => {
                      const iss = importIssues.get(r.tempId);
                      const hasErr = Boolean(iss && !iss.isComplete);
                      return (
                        <tr key={r.tempId} className={hasErr ? 'bg-rose-50/50' : 'bg-white'}>
                          <td className="py-1.5 px-2 text-center font-mono-num text-[11px] text-[#64748b]">
                            {idx + 1}
                          </td>
                          <td className="py-1 px-1">
                            <input
                              type="text"
                              value={r.roll}
                              onChange={(e) =>
                                updateRow(r.tempId, { roll: sanitizeDigitsOnly(e.target.value) })
                              }
                              className={`w-full h-7 px-1.5 font-mono-num text-xs rounded border ${
                                iss?.roll ? 'border-rose-500 bg-rose-50' : 'border-[#b9ddd5]'
                              }`}
                            />
                          </td>
                          <td className="py-1 px-1">
                            <input
                              type="text"
                              maxLength={6}
                              value={r.studentCode}
                              onChange={(e) =>
                                updateRow(r.tempId, {
                                  studentCode: e.target.value.replace(/\D/g, '').slice(0, 6),
                                })
                              }
                              placeholder={tx('Auto', 'অটো')}
                              className={`w-full h-7 px-1.5 font-mono-num text-xs rounded border ${
                                iss?.studentCode ? 'border-rose-500 bg-rose-50' : 'border-[#b9ddd5]'
                              }`}
                            />
                          </td>
                          <td className="py-1 px-1">
                            <input
                              type="text"
                              value={r.name}
                              onChange={(e) =>
                                updateRow(r.tempId, { name: sanitizeNameOnly(e.target.value) })
                              }
                              className={`w-full h-7 px-1.5 text-xs rounded border ${
                                iss?.name ? 'border-rose-500 bg-rose-50' : 'border-[#b9ddd5]'
                              }`}
                            />
                          </td>
                          <td className="py-1 px-1">
                            <input
                              type="text"
                              value={r.fatherName}
                              onChange={(e) =>
                                updateRow(r.tempId, { fatherName: sanitizeNameOnly(e.target.value) })
                              }
                              className={`w-full h-7 px-1.5 text-xs rounded border ${
                                iss?.fatherName ? 'border-rose-500 bg-rose-50' : 'border-[#b9ddd5]'
                              }`}
                            />
                          </td>
                          <td className="py-1 px-1">
                            <input
                              type="text"
                              value={r.motherName}
                              onChange={(e) =>
                                updateRow(r.tempId, { motherName: sanitizeNameOnly(e.target.value) })
                              }
                              className={`w-full h-7 px-1.5 text-xs rounded border ${
                                iss?.motherName ? 'border-rose-500 bg-rose-50' : 'border-[#b9ddd5]'
                              }`}
                            />
                          </td>
                          <td className="py-1 px-1">
                            <input
                              type="text"
                              maxLength={11}
                              value={r.guardianPhone}
                              onChange={(e) =>
                                updateRow(r.tempId, {
                                  guardianPhone: e.target.value.replace(/\D/g, '').slice(0, 11),
                                })
                              }
                              className={`w-full h-7 px-1.5 font-mono-num text-xs rounded border ${
                                iss?.guardianPhone ? 'border-rose-500 bg-rose-50' : 'border-[#b9ddd5]'
                              }`}
                            />
                          </td>
                          <td className="py-1 px-1">
                            <select
                              value={r.gender}
                              onChange={(e) =>
                                updateRow(r.tempId, {
                                  gender: e.target.value as '' | 'Male' | 'Female',
                                })
                              }
                              className="w-full h-7 px-1 text-xs rounded border border-[#b9ddd5] bg-white"
                            >
                              <option value="Male">{tx('Male', 'ছাত্র')}</option>
                              <option value="Female">{tx('Female', 'ছাত্রী')}</option>
                            </select>
                          </td>
                          <td className="py-1 px-1">
                            <select
                              value={r.religion}
                              onChange={(e) =>
                                updateRow(r.tempId, {
                                  religion: e.target.value as DraftStudentRow['religion'],
                                })
                              }
                              className="w-full h-7 px-1 text-xs rounded border border-[#b9ddd5] bg-white"
                            >
                              <option value="Islam">{tx('Islam', 'ইসলাম')}</option>
                              <option value="Hinduism">{tx('Hinduism', 'হিন্দু')}</option>
                              <option value="Christianity">{tx('Christian', 'খ্রিস্টান')}</option>
                              <option value="Buddhism">{tx('Buddhism', 'বৌদ্ধ')}</option>
                            </select>
                          </td>
                          <td className="py-1 px-1 text-center">
                            <button
                              type="button"
                              onClick={() => removeRow(r.tempId)}
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Sticky Bottom Action & Validation Bar */}
        <div className="sticky bottom-[68px] lg:bottom-3 z-30 mt-4 bg-white/95 backdrop-blur border border-[#b9ddd5] rounded-2xl shadow-[0_6px_22px_rgba(3,49,47,0.12)] px-3.5 sm:px-5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold font-mono-num">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {tx('Ready', 'প্রস্তুত')}: {summaryStats.ready}
              </span>
              {summaryStats.invalid > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-700 font-semibold font-mono-num">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {tx('Incomplete / Error', 'ত্রুটি/অসম্পূর্ণ')}: {summaryStats.invalid}
                </span>
              )}
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => setSendSms((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold cursor-pointer transition-colors ${
                  sendSms
                    ? 'bg-[#075a54] border-[#075a54] text-white'
                    : 'bg-white border-[#b9ddd5] text-[#475569]'
                }`}
              >
                <span>
                  {tx('SMS:', 'SMS:')} {sendSms ? tx('ON', 'চালু') : tx('OFF', 'বন্ধ')}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {entryMode !== 'import' && (
                <button
                  type="button"
                  disabled={!canEdit || saving || summaryStats.ready === 0 || summaryStats.invalid > 0}
                  onClick={() => void handleSaveBatch(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-[#075a54] bg-[#eef8f5] border border-[#0f8f7f]/40 hover:bg-[#ddf0eb] cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{tx('Save & Add Next', 'সেভ ও আরেকজন')}</span>
                  <span className="sm:hidden">{tx('+Next', '+নতুন')}</span>
                </button>
              )}

              <button
                type="submit"
                disabled={!canEdit || saving || summaryStats.ready === 0 || summaryStats.invalid > 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white shadow-xs cursor-pointer disabled:opacity-50"
                style={{ background: 'linear-gradient(135deg, #0f8f7f, #075a54)' }}
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>
                  {saving
                    ? tx('Saving...', 'সেভ হচ্ছে...')
                    : entryMode === 'import'
                      ? `${tx('Import All', 'সব ইমপোর্ট')} (${summaryStats.ready})`
                      : `${tx('Save All', 'সব সেভ করুন')} (${summaryStats.ready})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
};
