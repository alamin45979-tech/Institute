import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Printer,
  Save,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import {
  hasDigitsInName,
  sanitizeDigitsOnly,
  sanitizeNameOnly,
  transliterateEnToBn,
} from '../lib/inputValidation';
import {
  bulkUpdateStudents,
  deleteStudentsBatch,
  isValidSixDigitStudentCode,
} from '../services/studentService';
import { StudentAcademicInfoPage } from './StudentAcademicInfoPage';
import { StudentBasicInfoPage } from './StudentBasicInfoPage';
import { StudentGenderSummaryPage } from './StudentGenderSummaryPage';
import { StudentIdPage } from './StudentIdPage';
import { StudentListReportPage } from './StudentListReportPage';
import { StudentOtherInfoPage } from './StudentOtherInfoPage';
import { StudentPromoPushbackPage } from './StudentPromoPushbackPage';
import { StudentPromoWithMeritPage } from './StudentPromoWithMeritPage';
import { StudentPromoWithoutMeritPage } from './StudentPromoWithoutMeritPage';
import { StudentReligionSummaryPage } from './StudentReligionSummaryPage';
import { StudentStatusPage } from './StudentStatusPage';
import { StudentTotalSummaryPage } from './StudentTotalSummaryPage';
import { StudentUpdateTabsBar } from './StudentUpdateTabsBar';
import type { StudentPromoScreenId } from '../lib/studentPromoShared';
import type { StudentReportScreenId } from '../lib/studentReportShared';
import type { StudentUpdateScreenId } from '../lib/studentUpdateShared';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  ExamSetupPayload,
  Institute,
  InstituteStats,
  StudentCategory,
  StudentGender,
  StudentRecord,
  StudentReligion,
} from '../types/portal';

export type StudentInfoScreenMode =
  | 'stu-update-basic'
  | 'stu-update-academic'
  | 'stu-update-id'
  | 'stu-update-other'
  | 'stu-update-status'
  | 'stu-promo-merit'
  | 'stu-promo-without'
  | 'stu-promo-pushback'
  | 'stu-rep-total'
  | 'stu-rep-gender'
  | 'stu-rep-religion'
  | 'stu-rep-list';

interface StudentInfoSuiteProps {
  mode: StudentInfoScreenMode;
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig?: ClassMappingsPayload;
  examSetup?: ExamSetupPayload;
  students: StudentRecord[];
  onStudentsUpdated: (allStudents: StudentRecord[], nextStats: InstituteStats) => void;
  onGoEnroll: () => void;
  onNavigateUpdateTab?: (screen: StudentUpdateScreenId) => void;
  onNavigatePromoTab?: (screen: StudentPromoScreenId) => void;
  onNavigateReportTab?: (screen: StudentReportScreenId) => void;
}

const GENDERS: StudentGender[] = ['Male', 'Female'];
const RELIGIONS: StudentReligion[] = ['Islam', 'Hinduism', 'Christianity', 'Buddhism'];
const CATEGORIES: StudentCategory[] = ['General', 'Scholarship', 'Special', 'Residential'];

function csvCell(value: unknown): string {
  const s = String(value ?? '');
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<unknown>>) {
  const lines = [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function sortByRollThenName(a: StudentRecord, b: StudentRecord): number {
  const rA = Number(a.roll);
  const rB = Number(b.roll);
  if (!Number.isNaN(rA) && !Number.isNaN(rB) && rA !== rB) return rA - rB;
  return a.name.localeCompare(b.name);
}

export const StudentInfoSuite: React.FC<StudentInfoSuiteProps> = ({
  mode,
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  examSetup,
  students,
  onStudentsUpdated,
  onGoEnroll,
  onNavigateUpdateTab,
  onNavigatePromoTab,
  onNavigateReportTab,
}) => {
  const { tx } = useLanguage();
  const defaultYear = masterConfig.activeYear || masterConfig.academicYears[0] || '2026';

  // Common Filter Bar
  const [fYear, setFYear] = useState<string>(defaultYear);
  const [fDept, setFDept] = useState<string>('ALL');
  const [fClass, setFClass] = useState<string>('ALL');
  const [fShift, setFShift] = useState<string>('ALL');
  const [fSection, setFSection] = useState<string>('ALL');
  const [fGroup, setFGroup] = useState<string>('ALL');
  const [fStatus, setFStatus] = useState<'active' | 'inactive' | 'all'>('active');
  const [search, setSearch] = useState('');

  // Draft inline edits keyed by student.id
  const [drafts, setDrafts] = useState<Record<string, Partial<StudentRecord>>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Student ID generator pattern
  const [idPattern, setIdPattern] = useState<'six-digit' | 'custom-seq' | 'code-seq' | 'yr-dept-roll'>('six-digit');
  const [idPrefix, setIdPrefix] = useState(institute.code || 'STU');
  const [idStartSeq, setIdStartSeq] = useState('1');

  // Status bulk note
  const [bulkStatusNote, setBulkStatusNote] = useState('');
  const [deleteConfirmIds, setDeleteConfirmIds] = useState<string[] | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Reset transient drafts & messages on mode switch
  useEffect(() => {
    setDrafts({});
    setSelectedIds(new Set());
    setFeedback(null);
    if (mode === 'stu-update-status') {
      setFStatus('all');
    } else if (mode === 'stu-rep-list') {
      setFStatus('active');
    }
  }, [mode]);

  const isStatusFilterShown = mode === 'stu-update-status' || mode === 'stu-rep-list';

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students
      .filter((s) => {
        if (fYear !== 'ALL' && s.academicYear !== fYear) return false;
        if (fDept !== 'ALL' && s.department !== fDept) return false;
        if (fClass !== 'ALL' && s.className !== fClass) return false;
        if (fShift !== 'ALL' && s.shift !== fShift) return false;
        if (fSection !== 'ALL' && s.section !== fSection) return false;
        if (fGroup !== 'ALL' && s.group !== fGroup) return false;
        if (isStatusFilterShown) {
          if (fStatus !== 'all' && s.status !== fStatus) return false;
        }
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          (s.nameBn || '').toLowerCase().includes(q) ||
          s.studentCode.toLowerCase().includes(q) ||
          s.roll.toLowerCase().includes(q) ||
          s.guardianPhone.toLowerCase().includes(q) ||
          s.guardianName.toLowerCase().includes(q)
        );
      })
      .sort(sortByRollThenName);
  }, [
    students,
    fYear,
    fDept,
    fClass,
    fShift,
    fSection,
    fGroup,
    fStatus,
    search,
    isStatusFilterShown,
  ]);

  const setDraftField = <K extends keyof StudentRecord>(
    id: string,
    key: K,
    value: StudentRecord[K]
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || {}), [key]: value },
    }));
  };

  const getFieldValue = <K extends keyof StudentRecord>(
    student: StudentRecord,
    key: K
  ): StudentRecord[K] => {
    const d = drafts[student.id];
    if (d && key in d) return d[key] as StudentRecord[K];
    return student[key];
  };

  const dirtyCount = Object.keys(drafts).length;

  const duplicateRollBlocked = (masterConfig.generalConfig?.duplicateRollAllow || 'no') === 'no';

  const handleSaveAllDrafts = async () => {
    if (!canEdit) return;
    const entries = Object.entries(drafts);
    if (!entries.length) return;

    if (
      duplicateRollBlocked &&
      entries.some(
        ([, patch]) =>
          'roll' in patch ||
          'academicYear' in patch ||
          'department' in patch ||
          'className' in patch ||
          'shift' in patch ||
          'section' in patch ||
          'status' in patch
      )
    ) {
      const merged = students.map((s) => (drafts[s.id] ? { ...s, ...drafts[s.id] } : s));
      const seen = new Set<string>();
      for (const st of merged) {
        if (st.status !== 'active') continue;
        const r = st.roll.trim();
        if (!r) continue;
        const key = `${st.academicYear}|||${st.department}|||${st.className}|||${st.shift}|||${st.section}|||${r}`;
        if (seen.has(key)) {
          setFeedback({
            type: 'error',
            text: tx(
              `Duplicate roll ${r} is not allowed in ${st.className} (${st.shift} - ${st.section}).`,
              `${st.className} (${st.shift} - ${st.section})-এ ডুপ্লিকেট রোল ${r} অনুমোদিত নয় (General Configuration)।`
            ),
          });
          return;
        }
        seen.add(key);
      }
    }

    if (entries.some(([, patch]) => 'studentCode' in patch)) {
      const merged = students.map((s) => (drafts[s.id] ? { ...s, ...drafts[s.id] } : s));
      const seenCodes = new Set<string>();
      for (const st of merged) {
        const cleanCode = (st.studentCode || '').trim();
        const isEdited = Boolean(drafts[st.id] && 'studentCode' in drafts[st.id]);
        if (isEdited) {
          if (!cleanCode) {
            setFeedback({
              type: 'error',
              text: tx(
                `Student ID cannot be empty (${st.name}).`,
                `শিক্ষার্থীর আইডি ফাঁকা রাখা যাবে না (${st.name})।`
              ),
            });
            return;
          }
          if (
            (idPattern === 'six-digit' || idPattern === 'custom-seq') &&
            !isValidSixDigitStudentCode(cleanCode)
          ) {
            setFeedback({
              type: 'error',
              text: tx(
                `Student ID "${cleanCode}" for ${st.name} must be exactly 6 digits (e.g. 260001).`,
                `${st.name}-এর আইডি "${cleanCode}" অবশ্যই ৬ সংখ্যার হতে হবে (যেমন: 260001)।`
              ),
            });
            return;
          }
        }
        if (!cleanCode) continue;
        if (seenCodes.has(cleanCode)) {
          setFeedback({
            type: 'error',
            text: tx(
              `Duplicate Student ID "${cleanCode}" found (${st.name}). Every student must have a unique ID.`,
              `ডুপ্লিকেট শিক্ষার্থী আইডি "${cleanCode}" পাওয়া গেছে (${st.name})। প্রতিটি শিক্ষার্থীর আইডি আলাদা হতে হবে।`
            ),
          });
          return;
        }
        seenCodes.add(cleanCode);
      }
    }

    for (const [id, patch] of entries) {
      if ('roll' in patch && typeof patch.roll === 'string') {
        const cleanRoll = patch.roll.trim();
        if (cleanRoll && !/^\d+$/.test(cleanRoll)) {
          const st = students.find((s) => s.id === id);
          setFeedback({
            type: 'error',
            text: tx(
              `Class Roll for ${st?.name || 'student'} must contain digits only.`,
              `${st?.name || 'শিক্ষার্থী'}-এর রোলে শুধু সংখ্যা ব্যবহার করা যাবে।`
            ),
          });
          return;
        }
      }
      if (
        ('fatherName' in patch && hasDigitsInName(String(patch.fatherName || ''))) ||
        ('motherName' in patch && hasDigitsInName(String(patch.motherName || '')))
      ) {
        const st = students.find((s) => s.id === id);
        setFeedback({
          type: 'error',
          text: tx(
            `Parent name for ${st?.name || 'student'} cannot contain numbers.`,
            `${st?.name || 'শিক্ষার্থী'}-এর পিতা/মাতার নামে কোনো সংখ্যা ব্যবহার করা যাবে না।`
          ),
        });
        return;
      }
      if ('birthRegNo' in patch && typeof patch.birthRegNo === 'string') {
        const cleanNid = patch.birthRegNo.trim();
        if (cleanNid && !/^\d{17}$/.test(cleanNid)) {
          const st = students.find((s) => s.id === id);
          setFeedback({
            type: 'error',
            text: tx(
              `NID / Birth Reg. No. for ${st?.name || 'student'} must be exactly 17 digits.`,
              `${st?.name || 'শিক্ষার্থী'}-এর এনআইডি / জন্ম নিবন্ধন নম্বর অবশ্যই ১৭ ডিজিটের হতে হবে।`
            ),
          });
          return;
        }
      }
    }

    setSaving(true);
    setFeedback(null);
    try {
      const byId = new Map(students.map((s) => [s.id, s]));
      const updates = entries.map(([id, patch]) => {
        const nextPatch: Partial<StudentRecord> = { ...patch };
        if ('studentCode' in nextPatch && typeof nextPatch.studentCode === 'string') {
          nextPatch.studentCode = nextPatch.studentCode.trim();
        }
        if ('fatherName' in nextPatch && typeof nextPatch.fatherName === 'string') {
          nextPatch.fatherName = nextPatch.fatherName.trim();
          nextPatch.fatherNameBn = transliterateEnToBn(nextPatch.fatherName);
        }
        if ('motherName' in nextPatch && typeof nextPatch.motherName === 'string') {
          nextPatch.motherName = nextPatch.motherName.trim();
          nextPatch.motherNameBn = transliterateEnToBn(nextPatch.motherName);
        }
        if (('fatherName' in nextPatch || 'motherName' in nextPatch) && !('guardianName' in nextPatch)) {
          const prev = byId.get(id);
          const f = (nextPatch.fatherName ?? prev?.fatherName ?? '').trim();
          const m = (nextPatch.motherName ?? prev?.motherName ?? '').trim();
          if (f || m) nextPatch.guardianName = f || m;
        }
        return { id, patch: nextPatch };
      });
      const { allStudents, nextStats } = await bulkUpdateStudents(institute, currentUid, updates);
      onStudentsUpdated(allStudents, nextStats);
      setDrafts({});
      setFeedback({
        type: 'success',
        text: tx(
          `Saved updates for ${updates.length} student(s).`,
          `${updates.length} জন শিক্ষার্থীর তথ্য সফলভাবে সংরক্ষণ হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save student updates.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAutoGenerateIds = () => {
    if (!filteredStudents.length) return;
    const startNum = Math.max(1, Number.parseInt(idStartSeq, 10) || 1);
    const cleanPrefix = (idPrefix.trim() || institute.code || 'STU').toUpperCase();
    const nextDrafts: Record<string, Partial<StudentRecord>> = { ...drafts };
    filteredStudents.forEach((s, idx) => {
      const yr = (s.academicYear || defaultYear).replace(/[^0-9]/g, '').slice(-2).padStart(2, '0') || '26';
      const deptCode = s.department.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase() || 'GEN';
      let generated: string;
      if (idPattern === 'six-digit') {
        const seq = Math.min(9999, startNum + idx);
        generated = `${yr}${String(seq).padStart(4, '0')}`;
      } else if (idPattern === 'custom-seq') {
        const num = Math.min(999999, startNum + idx);
        generated = String(num).padStart(6, '0');
      } else if (idPattern === 'code-seq') {
        generated = `${cleanPrefix}-${yr}${String(startNum + idx).padStart(4, '0')}`;
      } else {
        generated = `${yr}-${deptCode}-${String(s.roll || idx + 1).padStart(3, '0')}`;
      }
      nextDrafts[s.id] = { ...(nextDrafts[s.id] || {}), studentCode: generated };
    });
    setDrafts(nextDrafts);
    setFeedback({
      type: 'success',
      text: tx(
        `Generated preview IDs for ${filteredStudents.length} student(s). Click Save Changes to persist.`,
        `${filteredStudents.length} জন শিক্ষার্থীর আইডি তৈরি হয়েছে। স্থায়ী করতে Save Changes ক্লিক করুন।`
      ),
    });
  };

  const handleBulkToggleStatus = (nextStatus: 'active' | 'inactive') => {
    if (!selectedIds.size) return;
    setDrafts((prev) => {
      const next = { ...prev };
      selectedIds.forEach((id) => {
        next[id] = {
          ...(next[id] || {}),
          status: nextStatus,
          ...(bulkStatusNote.trim() ? { statusNote: bulkStatusNote.trim() } : {}),
        };
      });
      return next;
    });
  };

  const handleConfirmDelete = async () => {
    if (!canEdit || !deleteConfirmIds || deleteConfirmIds.length === 0) return;
    setDeleting(true);
    setFeedback(null);
    try {
      const { allStudents, nextStats, deletedCount } = await deleteStudentsBatch(
        institute,
        currentUid,
        deleteConfirmIds
      );
      onStudentsUpdated(allStudents, nextStats);
      const removedSet = new Set(deleteConfirmIds);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        removedSet.forEach((id) => next.delete(id));
        return next;
      });
      setDrafts((prev) => {
        const next = { ...prev };
        removedSet.forEach((id) => delete next[id]);
        return next;
      });
      setDeleteConfirmIds(null);
      setFeedback({
        type: 'success',
        text: tx(
          `Permanently deleted ${deletedCount.toLocaleString('en-US')} student(s).`,
          `${deletedCount.toLocaleString('en-US')} জন শিক্ষার্থীর তথ্য স্থায়ীভাবে ডিলিট করা হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Failed to delete student(s).', 'শিক্ষার্থীর তথ্য ডিলিট করা যায়নি।'),
      });
    } finally {
      setDeleting(false);
    }
  };

  const toggleSelectAll = (list: StudentRecord[]) => {
    if (selectedIds.size === list.length && list.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(list.map((s) => s.id)));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Summary aggregations for Reports
  const summaryGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        department: string;
        className: string;
        section: string;
        total: number;
        active: number;
        inactive: number;
        male: number;
        female: number;
        otherGender: number;
        islam: number;
        hinduism: number;
        christianity: number;
        buddhism: number;
        otherReligion: number;
        general: number;
        scholarship: number;
        special: number;
        residential: number;
      }
    >();

    for (const s of filteredStudents) {
      const key = `${s.department}|||${s.className}|||${s.section}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          department: s.department,
          className: s.className,
          section: s.section,
          total: 0,
          active: 0,
          inactive: 0,
          male: 0,
          female: 0,
          otherGender: 0,
          islam: 0,
          hinduism: 0,
          christianity: 0,
          buddhism: 0,
          otherReligion: 0,
          general: 0,
          scholarship: 0,
          special: 0,
          residential: 0,
        });
      }
      const g = map.get(key)!;
      g.total += 1;
      if (s.status === 'active') g.active += 1;
      else g.inactive += 1;

      if (s.gender === 'Male') g.male += 1;
      else if (s.gender === 'Female') g.female += 1;
      else g.otherGender += 1;

      if (s.religion === 'Islam') g.islam += 1;
      else if (s.religion === 'Hinduism') g.hinduism += 1;
      else if (s.religion === 'Christianity') g.christianity += 1;
      else if (s.religion === 'Buddhism') g.buddhism += 1;
      else g.otherReligion += 1;

      if (s.category === 'General') g.general += 1;
      else if (s.category === 'Scholarship') g.scholarship += 1;
      else if (s.category === 'Special') g.special += 1;
      else if (s.category === 'Residential') g.residential += 1;
    }

    return Array.from(map.values()).sort(
      (a, b) =>
        a.department.localeCompare(b.department) ||
        a.className.localeCompare(b.className) ||
        a.section.localeCompare(b.section)
    );
  }, [filteredStudents]);

  const summaryTotals = useMemo(() => {
    return summaryGroups.reduce(
      (acc, r) => ({
        total: acc.total + r.total,
        active: acc.active + r.active,
        inactive: acc.inactive + r.inactive,
        male: acc.male + r.male,
        female: acc.female + r.female,
        otherGender: acc.otherGender + r.otherGender,
        islam: acc.islam + r.islam,
        hinduism: acc.hinduism + r.hinduism,
        christianity: acc.christianity + r.christianity,
        buddhism: acc.buddhism + r.buddhism,
        otherReligion: acc.otherReligion + r.otherReligion,
        general: acc.general + r.general,
        scholarship: acc.scholarship + r.scholarship,
        special: acc.special + r.special,
        residential: acc.residential + r.residential,
      }),
      {
        total: 0,
        active: 0,
        inactive: 0,
        male: 0,
        female: 0,
        otherGender: 0,
        islam: 0,
        hinduism: 0,
        christianity: 0,
        buddhism: 0,
        otherReligion: 0,
        general: 0,
        scholarship: 0,
        special: 0,
        residential: 0,
      }
    );
  }, [summaryGroups]);

  const headerMeta: Record<StudentInfoScreenMode, { title: string; subtitle: string }> = {
    'stu-update-basic': {
      title: tx('Basic Info', 'মৌলিক তথ্য আপডেট'),
      subtitle: tx(
        'Inline bulk update student names, gender, religion, blood group, DOB, and guardian contacts.',
        'শিক্ষার্থীর নাম, লিঙ্গ, ধর্ম, রক্তের গ্রুপ, জন্ম তারিখ ও অভিভাবকের তথ্য একসাথে আপডেট করুন।'
      ),
    },
    'stu-update-academic': {
      title: tx('Academic Info', 'একাডেমিক তথ্য আপডেট'),
      subtitle: tx(
        'Update roll number, academic year, session, department, class, shift, section, group, and category.',
        'রোল, শিক্ষাবর্ষ, সেশন, বিভাগ, শ্রেণি, শিফট, শাখা, গ্রুপ ও ক্যাটাগরি পরিবর্তন করুন।'
      ),
    },
    'stu-update-id': {
      title: tx('Student ID', 'শিক্ষার্থী আইডি আপডেট'),
      subtitle: tx(
        'Edit individual student IDs or auto-generate consistent IDs for the filtered class.',
        'প্রতিটি শিক্ষার্থীর আইডি সম্পাদনা বা এক ক্লিকে অটো-জেনারেট করুন।'
      ),
    },
    'stu-update-other': {
      title: tx('Student Other Info', 'অন্যান্য তথ্য আপডেট'),
      subtitle: tx(
        'Update father/mother name, birth registration, addresses, previous school, email, and notes.',
        'পিতা-মাতার নাম, জন্ম নিবন্ধন, ঠিকানা, পূর্ববর্তী বিদ্যালয়, ইমেইল ও মন্তব্য আপডেট করুন।'
      ),
    },
    'stu-update-status': {
      title: tx('Student Status', 'শিক্ষার্থীর স্ট্যাটাস'),
      subtitle: tx(
        'Activate or deactivate student profiles individually or in bulk with optional reason notes.',
        'এককভাবে বা একসাথে শিক্ষার্থীদের সক্রিয়/নিষ্ক্রিয় করুন ও নোট সংযুক্ত করুন।'
      ),
    },
    'stu-promo-merit': {
      title: tx('Migration: Promotion With Merit', 'শ্রেণি উত্তীর্ণ (মেধাক্রম সহ)'),
      subtitle: tx(
        'Enter merit positions or GPA, auto-assign new roll numbers, and migrate selected students.',
        'মেধাক্রম বা জিপিএ দিয়ে নতুন রোল নির্ধারণ করুন এবং নির্বাচিত শিক্ষার্থীদের পরবর্তী শ্রেণিতে উত্তীর্ণ করুন।'
      ),
    },
    'stu-promo-without': {
      title: tx('Migration: Promotion Without Merit', 'শ্রেণি উত্তীর্ণ (মেধাক্রম ছাড়া)'),
      subtitle: tx(
        'Promote selected active students while keeping current roll numbers or assigning sequential rolls.',
        'বর্তমান রোল রেখে অথবা ক্রমিক রোল দিয়ে নির্বাচিত শিক্ষার্থীদের পরবর্তী শ্রেণিতে উত্তীর্ণ করুন।'
      ),
    },
    'stu-promo-pushback': {
      title: tx('Migration: Push back', 'প্রমোশন পুশব্যাক (পূর্বাবস্থায় ফেরত)'),
      subtitle: tx(
        'Review recent promotion batches and safely revert students back to their previous class and roll.',
        'সাম্প্রতিক প্রমোশন ব্যাচগুলো দেখুন এবং প্রয়োজনে শিক্ষার্থীদের আগের শ্রেণি ও রোলে ফিরিয়ে নিন।'
      ),
    },
    'stu-rep-total': {
      title: tx('Total Student Summary Report', 'মোট শিক্ষার্থীর সারসংক্ষেপ রিপোর্ট'),
      subtitle: tx(
        'Class and section breakdown of active, inactive, and category-wise enrolled students.',
        'শ্রেণি ও শাখা অনুযায়ী সক্রিয়, নিষ্ক্রিয় ও ক্যাটাগরি-ভিত্তিক শিক্ষার্থীর পরিসংখ্যান।'
      ),
    },
    'stu-rep-gender': {
      title: tx('Gender Wise Student Summary Report', 'লিঙ্গভিত্তিক শিক্ষার্থীর সারসংক্ষেপ'),
      subtitle: tx(
        'Male, female, and other student distribution across classes and sections with percentages.',
        'শ্রেণি ও শাখা অনুযায়ী ছাত্র, ছাত্রী ও অন্যান্য শিক্ষার্থীর সংখ্যা ও শতকরা হার।'
      ),
    },
    'stu-rep-religion': {
      title: tx('Religion wise Student Summary Report', 'ধর্মভিত্তিক শিক্ষার্থীর সারসংক্ষেপ'),
      subtitle: tx(
        'Class and section distribution across Islam, Hinduism, Christianity, Buddhism, and Other.',
        'শ্রেণি ও শাখা অনুযায়ী ধর্মভিত্তিক শিক্ষার্থীর সংখ্যা।'
      ),
    },
    'stu-rep-list': {
      title: tx('Active Students: List Report', 'সক্রিয় শিক্ষার্থীর তালিকা রিপোর্ট'),
      subtitle: tx(
        'Printable and CSV-exportable student roster with roll, ID, guardian phone, and academic details.',
        'প্রিন্ট ও CSV ডাউনলোডযোগ্য শিক্ষার্থীর পূর্ণাঙ্গ তালিকা।'
      ),
    },
  };

  const renderFilterBar = () => (
    <div className="bg-white border border-slate-200 rounded-xl p-4 print:hidden">
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            {tx('Year', 'শিক্ষাবর্ষ')}
          </label>
          <select
            value={fYear}
            onChange={(e) => setFYear(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none"
          >
            <option value="ALL">{tx('All Years', 'সকল বর্ষ')}</option>
            {masterConfig.academicYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            {tx('Department', 'বিভাগ')}
          </label>
          <select
            value={fDept}
            onChange={(e) => setFDept(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none"
          >
            <option value="ALL">{tx('All Depts', 'সকল বিভাগ')}</option>
            {masterConfig.departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            {tx('Class', 'শ্রেণি')}
          </label>
          <select
            value={fClass}
            onChange={(e) => setFClass(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none"
          >
            <option value="ALL">{tx('All Classes', 'সকল শ্রেণি')}</option>
            {masterConfig.classes.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            {tx('Shift', 'শিফট')}
          </label>
          <select
            value={fShift}
            onChange={(e) => setFShift(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none"
          >
            <option value="ALL">{tx('All Shifts', 'সকল শিফট')}</option>
            {masterConfig.shifts.map((sh) => (
              <option key={sh} value={sh}>
                {sh}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            {tx('Section', 'শাখা')}
          </label>
          <select
            value={fSection}
            onChange={(e) => setFSection(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none"
          >
            <option value="ALL">{tx('All Sections', 'সকল শাখা')}</option>
            {masterConfig.sections.map((sec) => (
              <option key={sec} value={sec}>
                {sec}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            {tx('Group', 'গ্রুপ')}
          </label>
          <select
            value={fGroup}
            onChange={(e) => setFGroup(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none"
          >
            <option value="ALL">{tx('All Groups', 'সকল গ্রুপ')}</option>
            {masterConfig.groups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            {isStatusFilterShown ? tx('Status', 'স্ট্যাটাস') : tx('Search', 'খুঁজুন')}
          </label>
          {isStatusFilterShown ? (
            <select
              value={fStatus}
              onChange={(e) => setFStatus(e.target.value as 'active' | 'inactive' | 'all')}
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none"
            >
              <option value="active">{tx('Active', 'সক্রিয়')}</option>
              <option value="inactive">{tx('Inactive', 'নিষ্ক্রিয়')}</option>
              <option value="all">{tx('All Status', 'সবগুলো')}</option>
            </select>
          ) : (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tx('Name / ID / Roll', 'নাম / আইডি / রোল')}
                className="w-full pl-7 pr-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none"
              />
            </div>
          )}
        </div>
      </div>

      {isStatusFilterShown && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tx('Search name, ID, roll, or phone...', 'নাম, আইডি, রোল বা ফোন খুঁজুন...')}
              className="w-full pl-7 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none"
            />
          </div>
          <div className="text-xs text-slate-500 tabular-nums">
            {tx('Matching:', 'মিলেছে:')}{' '}
            <span className="font-semibold text-slate-900">{filteredStudents.length}</span>
          </div>
        </div>
      )}
    </div>
  );

  const renderEmptyState = () => (
    <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
      <div className="w-11 h-11 rounded-xl bg-blue-50 text-[#2563eb] flex items-center justify-center mx-auto mb-3">
        <Users className="w-5 h-5" />
      </div>
      <div className="text-sm font-semibold text-slate-900">
        {students.length === 0
          ? tx('No students enrolled yet', 'এখনো কোনো শিক্ষার্থী ভর্তি করা হয়নি')
          : tx('No students match the selected filters', 'নির্বাচিত ফিল্টারে কোনো শিক্ষার্থী পাওয়া যায়নি')}
      </div>
      <p className="text-xs text-slate-500 mt-1">
        {students.length === 0
          ? tx(
              'Enroll students manually or via Excel/CSV to manage updates, promotions, and reports.',
              'তথ্য আপডেট, প্রমোশন ও রিপোর্ট দেখতে প্রথমে নতুন শিক্ষার্থী ভর্তি করুন।'
            )
          : tx('Adjust the academic filters or clear the search box.', 'ফিল্টার পরিবর্তন করে আবার চেষ্টা করুন।')}
      </p>
      {students.length === 0 && (
        <button
          type="button"
          onClick={onGoEnroll}
          className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
        >
          <UserPlus className="w-3.5 h-3.5" />
          <span>{tx('Go to Enrollment Form', 'ভর্তি ফরমে যান')}</span>
        </button>
      )}
    </div>
  );

  const isUpdateMode = mode.startsWith('stu-update-');
  const isReportMode = mode.startsWith('stu-rep-');

  const handleExportReport = () => {
    if (mode === 'stu-rep-total') {
      downloadCsv(
        `total-student-summary-${fYear}.csv`,
        ['Department', 'Class', 'Section', 'Active', 'Inactive', 'General', 'Scholarship', 'Special', 'Residential', 'Total'],
        summaryGroups.map((r) => [
          r.department,
          r.className,
          r.section,
          r.active,
          r.inactive,
          r.general,
          r.scholarship,
          r.special,
          r.residential,
          r.total,
        ])
      );
    } else if (mode === 'stu-rep-gender') {
      downloadCsv(
        `gender-student-summary-${fYear}.csv`,
        ['Department', 'Class', 'Section', 'Male', 'Female', 'Other', 'Total'],
        summaryGroups.map((r) => [r.department, r.className, r.section, r.male, r.female, r.otherGender, r.total])
      );
    } else if (mode === 'stu-rep-religion') {
      downloadCsv(
        `religion-student-summary-${fYear}.csv`,
        ['Department', 'Class', 'Section', 'Islam', 'Hinduism', 'Christianity', 'Buddhism', 'Other', 'Total'],
        summaryGroups.map((r) => [
          r.department,
          r.className,
          r.section,
          r.islam,
          r.hinduism,
          r.christianity,
          r.buddhism,
          r.otherReligion,
          r.total,
        ])
      );
    } else if (mode === 'stu-rep-list') {
      downloadCsv(
        `student-list-${fYear}.csv`,
        ['Student ID', 'Roll', 'Name', "Father's Name", "Mother's Name", 'DOB', 'Gender', 'Religion', 'Mobile', 'Address', 'Class', 'Section', 'Shift', 'Group', 'Status'],
        filteredStudents.map((s) => [
          s.studentCode,
          s.roll,
          s.name,
          s.fatherName || '',
          s.motherName || '',
          s.dateOfBirth || '',
          s.gender,
          s.religion,
          s.guardianPhone,
          s.presentAddress || '',
          s.className,
          s.section,
          s.shift,
          s.group,
          s.status,
        ])
      );
    }
  };

  if (
    mode === 'stu-update-basic' ||
    mode === 'stu-update-academic' ||
    mode === 'stu-update-id' ||
    mode === 'stu-update-other' ||
    mode === 'stu-update-status'
  ) {
    return (
      <div>
        {onNavigateUpdateTab && (
          <StudentUpdateTabsBar
            instituteId={institute.id}
            activeMode={mode}
            students={students}
            onSwitchTab={onNavigateUpdateTab}
          />
        )}
        {mode === 'stu-update-basic' && (
          <StudentBasicInfoPage
            institute={institute}
            currentUid={currentUid}
            canEdit={canEdit}
            masterConfig={masterConfig}
            mappingsConfig={mappingsConfig}
            students={students}
            onStudentsUpdated={onStudentsUpdated}
          />
        )}
        {mode === 'stu-update-academic' && (
          <StudentAcademicInfoPage
            institute={institute}
            currentUid={currentUid}
            canEdit={canEdit}
            masterConfig={masterConfig}
            mappingsConfig={mappingsConfig}
            students={students}
            onStudentsUpdated={onStudentsUpdated}
          />
        )}
        {mode === 'stu-update-id' && (
          <StudentIdPage
            institute={institute}
            currentUid={currentUid}
            canEdit={canEdit}
            masterConfig={masterConfig}
            mappingsConfig={mappingsConfig}
            students={students}
            onStudentsUpdated={onStudentsUpdated}
          />
        )}
        {mode === 'stu-update-other' && (
          <StudentOtherInfoPage
            institute={institute}
            currentUid={currentUid}
            canEdit={canEdit}
            masterConfig={masterConfig}
            mappingsConfig={mappingsConfig}
            students={students}
            onStudentsUpdated={onStudentsUpdated}
          />
        )}
        {mode === 'stu-update-status' && (
          <StudentStatusPage
            institute={institute}
            currentUid={currentUid}
            canEdit={canEdit}
            masterConfig={masterConfig}
            mappingsConfig={mappingsConfig}
            students={students}
            onStudentsUpdated={onStudentsUpdated}
          />
        )}
      </div>
    );
  }

  if (mode === 'stu-promo-merit') {
    return (
      <StudentPromoWithMeritPage
        institute={institute}
        currentUid={currentUid}
        canEdit={canEdit}
        masterConfig={masterConfig}
        mappingsConfig={mappingsConfig}
        examSetup={examSetup}
        students={students}
        onStudentsUpdated={onStudentsUpdated}
        onSwitchTab={onNavigatePromoTab}
      />
    );
  }

  if (mode === 'stu-promo-without') {
    return (
      <StudentPromoWithoutMeritPage
        institute={institute}
        currentUid={currentUid}
        canEdit={canEdit}
        masterConfig={masterConfig}
        mappingsConfig={mappingsConfig}
        students={students}
        onStudentsUpdated={onStudentsUpdated}
        onSwitchTab={onNavigatePromoTab}
      />
    );
  }

  if (mode === 'stu-promo-pushback') {
    return (
      <StudentPromoPushbackPage
        institute={institute}
        currentUid={currentUid}
        canEdit={canEdit}
        masterConfig={masterConfig}
        mappingsConfig={mappingsConfig}
        students={students}
        onStudentsUpdated={onStudentsUpdated}
        onSwitchTab={onNavigatePromoTab}
      />
    );
  }

  if (mode === 'stu-rep-total') {
    return (
      <StudentTotalSummaryPage
        institute={institute}
        masterConfig={masterConfig}
        mappingsConfig={mappingsConfig}
        students={students}
        onSwitchTab={onNavigateReportTab}
      />
    );
  }

  if (mode === 'stu-rep-gender') {
    return (
      <StudentGenderSummaryPage
        institute={institute}
        masterConfig={masterConfig}
        mappingsConfig={mappingsConfig}
        students={students}
        onSwitchTab={onNavigateReportTab}
      />
    );
  }

  if (mode === 'stu-rep-religion') {
    return (
      <StudentReligionSummaryPage
        institute={institute}
        masterConfig={masterConfig}
        mappingsConfig={mappingsConfig}
        students={students}
        onSwitchTab={onNavigateReportTab}
      />
    );
  }

  if (mode === 'stu-rep-list') {
    return (
      <StudentListReportPage
        institute={institute}
        masterConfig={masterConfig}
        mappingsConfig={mappingsConfig}
        students={students}
        onSwitchTab={onNavigateReportTab}
      />
    );
  }

  return null;
};
