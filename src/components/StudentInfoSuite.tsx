import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import { getExamResult, makeResultId } from '../services/examService';
import {
  bulkUpdateStudents,
  deleteStudentsBatch,
  getStudentIndexMeta,
  isValidSixDigitStudentCode,
  promoteStudentsWithHistory,
  revertPromotionBatch,
} from '../services/studentService';
import type {
  AcademicMasterPayload,
  ExamSetupPayload,
  ExamStudentTabulationRow,
  Institute,
  InstituteStats,
  StudentCategory,
  StudentGender,
  StudentPromotionBatch,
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
  examSetup?: ExamSetupPayload;
  students: StudentRecord[];
  onStudentsUpdated: (allStudents: StudentRecord[], nextStats: InstituteStats) => void;
  onGoEnroll: () => void;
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
  examSetup,
  students,
  onStudentsUpdated,
  onGoEnroll,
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

  // Promotion target state
  const [tYear, setTYear] = useState<string>(defaultYear);
  const [tSession, setTSession] = useState<string>(masterConfig.sessions[0] || 'N/A');
  const [tDept, setTDept] = useState<string>(masterConfig.departments[0] || 'School');
  const [tClass, setTClass] = useState<string>(
    masterConfig.classes[1] || masterConfig.classes[0] || 'Seven'
  );
  const [tShift, setTShift] = useState<string>(masterConfig.shifts[0] || 'Day');
  const [tSection, setTSection] = useState<string>(masterConfig.sections[0] || 'A');
  const [tGroup, setTGroup] = useState<string>(masterConfig.groups[0] || 'Common');
  const [rollModeWithout, setRollModeWithout] = useState<'keep' | 'sequential'>('keep');
  const [meritInputs, setMeritInputs] = useState<
    Record<string, { merit: string; gpa: string; newRoll: string }>
  >({});
  const promoExamOptions = useMemo(() => {
    const exams = examSetup?.exams || [];
    const sems = exams.filter((e) => e.examType !== 'Class Test');
    return sems.length > 0 ? sems : exams;
  }, [examSetup]);
  const [promoExamId, setPromoExamId] = useState<string>(promoExamOptions[0]?.id || '');
  const [loadingExamResult, setLoadingExamResult] = useState(false);
  const [loadedResultMap, setLoadedResultMap] = useState<Record<string, ExamStudentTabulationRow>>({});

  useEffect(() => {
    if (promoExamOptions.length > 0 && !promoExamOptions.some((e) => e.id === promoExamId)) {
      setPromoExamId(promoExamOptions[0].id);
    }
  }, [promoExamOptions, promoExamId]);

  // Promotion pushback history
  const [batches, setBatches] = useState<StudentPromotionBatch[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [expandedBatchId, setExpandedBatchId] = useState<string | null>(null);
  const [revertingId, setRevertingId] = useState<string | null>(null);

  // Reset transient drafts & messages on mode switch
  useEffect(() => {
    setDrafts({});
    setSelectedIds(new Set());
    setLoadedResultMap({});
    setFeedback(null);
    if (mode === 'stu-update-status') {
      setFStatus('all');
    } else if (mode === 'stu-rep-list') {
      setFStatus('active');
    }
  }, [mode]);

  // Load promotion batches when entering pushback screen
  useEffect(() => {
    if (mode !== 'stu-promo-pushback') return;
    let cancelled = false;
    async function loadBatches() {
      setLoadingBatches(true);
      try {
        const meta = await getStudentIndexMeta(institute.id);
        if (!cancelled) setBatches(meta.promotionBatches || []);
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Unable to load promotion history.',
          });
        }
      } finally {
        if (!cancelled) setLoadingBatches(false);
      }
    }
    void loadBatches();
    return () => {
      cancelled = true;
    };
  }, [institute.id, mode]);

  const isStatusFilterShown = mode === 'stu-update-status' || mode === 'stu-rep-list';
  const isPromotionMode = mode === 'stu-promo-merit' || mode === 'stu-promo-without';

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
        } else if (isPromotionMode) {
          if (s.status !== 'active') return false;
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
    isPromotionMode,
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

    setSaving(true);
    setFeedback(null);
    try {
      const byId = new Map(students.map((s) => [s.id, s]));
      const updates = entries.map(([id, patch]) => {
        const nextPatch: Partial<StudentRecord> = { ...patch };
        if ('studentCode' in nextPatch && typeof nextPatch.studentCode === 'string') {
          nextPatch.studentCode = nextPatch.studentCode.trim();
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

  const handleAutoAssignMeritRolls = () => {
    const candidates = filteredStudents.filter((s) =>
      selectedIds.size > 0 ? selectedIds.has(s.id) : true
    );
    const ranked = [...candidates].sort((a, b) => {
      const mA = Number.parseFloat(meritInputs[a.id]?.merit || '');
      const mB = Number.parseFloat(meritInputs[b.id]?.merit || '');
      if (!Number.isNaN(mA) && !Number.isNaN(mB) && mA !== mB) return mA - mB;
      if (!Number.isNaN(mA)) return -1;
      if (!Number.isNaN(mB)) return 1;
      const gA = Number.parseFloat(meritInputs[a.id]?.gpa || '');
      const gB = Number.parseFloat(meritInputs[b.id]?.gpa || '');
      if (!Number.isNaN(gA) && !Number.isNaN(gB) && gA !== gB) return gB - gA;
      return sortByRollThenName(a, b);
    });
    setMeritInputs((prev) => {
      const next = { ...prev };
      ranked.forEach((s, idx) => {
        const cur = next[s.id] || { merit: '', gpa: '', newRoll: s.roll };
        next[s.id] = {
          merit: cur.merit || String(idx + 1),
          gpa: cur.gpa,
          newRoll: String(idx + 1),
        };
      });
      return next;
    });
  };

  const handleLoadAndFillFromExamResult = async () => {
    if (!promoExamId || filteredStudents.length === 0) return;
    setLoadingExamResult(true);
    setFeedback(null);
    try {
      const comboMap = new Map<string, { className: string; shift: string; section: string }>();
      for (const s of filteredStudents) {
        const k = `${s.className}|||${s.shift}|||${s.section}`;
        if (!comboMap.has(k)) {
          comboMap.set(k, { className: s.className, shift: s.shift, section: s.section });
        }
      }
      const docs = await Promise.all(
        Array.from(comboMap.values()).map((c) =>
          getExamResult(institute.id, makeResultId(promoExamId, c.className, c.shift, c.section))
        )
      );
      const map: Record<string, ExamStudentTabulationRow> = {};
      for (const d of docs) {
        if (!d) continue;
        for (const r of d.rows) {
          map[r.studentId] = r;
        }
      }

      if (Object.keys(map).length === 0) {
        setLoadedResultMap({});
        setFeedback({
          type: 'error',
          text: tx(
            'No processed exam result found for the filtered students. Run Result Process first.',
            'নির্বাচিত শিক্ষার্থীদের জন্য কোনো প্রসেসকৃত ফলাফল পাওয়া যায়নি। প্রথমে পরীক্ষার ফলাফল প্রসেস করুন।'
          ),
        });
        return;
      }

      setLoadedResultMap(map);
      const passedList = filteredStudents
        .filter((s) => map[s.id]?.passed)
        .sort((a, b) => {
          const rA = map[a.id];
          const rB = map[b.id];
          if (rA.meritPosition && rB.meritPosition && rA.meritPosition !== rB.meritPosition) {
            return rA.meritPosition - rB.meritPosition;
          }
          if (rB.gpa !== rA.gpa) return rB.gpa - rA.gpa;
          return rB.totalObtained - rA.totalObtained;
        });

      const nextMerit: Record<string, { merit: string; gpa: string; newRoll: string }> = { ...meritInputs };
      passedList.forEach((s, idx) => {
        const row = map[s.id];
        nextMerit[s.id] = {
          merit: String(row.meritPosition || idx + 1),
          gpa: row.gpa.toFixed(2),
          newRoll: String(idx + 1),
        };
      });
      for (const s of filteredStudents) {
        const row = map[s.id];
        if (row && !row.passed) {
          nextMerit[s.id] = {
            merit: '',
            gpa: row.gpa.toFixed(2),
            newRoll: s.roll,
          };
        }
      }

      setMeritInputs(nextMerit);
      setSelectedIds(new Set(passedList.map((s) => s.id)));
      setFeedback({
        type: 'success',
        text: tx(
          `Loaded exam results: ${passedList.length} passed student(s) ranked & selected for promotion.`,
          `পরীক্ষার ফলাফল লোড হয়েছে: ${passedList.length} জন উত্তীর্ণ শিক্ষার্থীর মেধাক্রম ও নতুন রোল অটো-ফিল করা হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load exam result.',
      });
    } finally {
      setLoadingExamResult(false);
    }
  };

  const handleExecutePromotion = async () => {
    if (!canEdit) return;
    const chosen = filteredStudents.filter((s) => selectedIds.has(s.id));
    if (!chosen.length) {
      setFeedback({
        type: 'error',
        text: tx(
          'Select at least one student to promote.',
          'উত্তীর্ণ করার জন্য কমপক্ষে একজন শিক্ষার্থী নির্বাচন করুন।'
        ),
      });
      return;
    }

    const isMerit = mode === 'stu-promo-merit';
    const items = chosen.map((s, idx) => {
      if (isMerit) {
        const entry = meritInputs[s.id];
        const meritNum = entry?.merit ? Number.parseInt(entry.merit, 10) : undefined;
        return {
          studentId: s.id,
          newRoll: (entry?.newRoll || s.roll).trim() || s.roll,
          meritPosition: meritNum && !Number.isNaN(meritNum) ? meritNum : undefined,
          gpa: entry?.gpa?.trim() || undefined,
        };
      }
      return {
        studentId: s.id,
        newRoll: rollModeWithout === 'sequential' ? String(idx + 1) : s.roll,
      };
    });

    if (duplicateRollBlocked) {
      const chosenSet = new Set(chosen.map((s) => s.id));
      const existingTargetRolls = new Set(
        students
          .filter(
            (s) =>
              s.status === 'active' &&
              !chosenSet.has(s.id) &&
              s.academicYear === tYear &&
              s.department === tDept &&
              s.className === tClass &&
              s.shift === tShift &&
              s.section === tSection
          )
          .map((s) => s.roll.trim())
      );
      const batchRolls = new Set<string>();
      for (const it of items) {
        const nr = it.newRoll.trim();
        if (batchRolls.has(nr) || existingTargetRolls.has(nr)) {
          setFeedback({
            type: 'error',
            text: tx(
              `Duplicate roll ${nr} detected in target class ${tClass} (${tSection}).`,
              `নতুন শ্রেণি ${tClass} (${tSection})-এ ডুপ্লিকেট রোল ${nr} পাওয়া গেছে।`
            ),
          });
          return;
        }
        batchRolls.add(nr);
      }
    }

    setSaving(true);
    setFeedback(null);
    try {
      const { allStudents, nextStats, batches: updatedBatches } =
        await promoteStudentsWithHistory(
          institute,
          currentUid,
          isMerit ? 'with-merit' : 'without-merit',
          items,
          {
            academicYear: tYear,
            session: tSession,
            department: tDept,
            className: tClass,
            shift: tShift,
            section: tSection,
            group: tGroup,
          }
        );

      onStudentsUpdated(allStudents, nextStats);
      setBatches(updatedBatches);
      setSelectedIds(new Set());
      setFeedback({
        type: 'success',
        text: tx(
          `Promoted ${chosen.length} student(s) to ${tYear} · ${tClass} (${tSection}). Saved snapshot for Promotion Pushback.`,
          `${chosen.length} জন শিক্ষার্থীকে ${tYear} · ${tClass} (${tSection})-এ উত্তীর্ণ করা হয়েছে। পুশব্যাকের জন্য ইতিহাস সংরক্ষিত হয়েছে।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Promotion failed.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRevertBatch = async (batchId: string) => {
    if (!canEdit) return;
    setRevertingId(batchId);
    setFeedback(null);
    try {
      const { allStudents, nextStats, batches: nextBatches } = await revertPromotionBatch(
        institute,
        currentUid,
        batchId
      );
      onStudentsUpdated(allStudents, nextStats);
      setBatches(nextBatches);
      setFeedback({
        type: 'success',
        text: tx(
          'Promotion batch reverted. Students restored to their previous class and roll.',
          'প্রমোশন পুশব্যাক সম্পন্ন হয়েছে। শিক্ষার্থীরা আগের শ্রেণি ও রোলে ফিরে গেছে।'
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Pushback failed.',
      });
    } finally {
      setRevertingId(null);
    }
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

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">{headerMeta[mode].title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{headerMeta[mode].subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {isUpdateMode && dirtyCount > 0 && (
            <button
              type="button"
              onClick={() => setDrafts({})}
              className="px-3 py-2 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              {tx('Discard', 'বাতিল')} ({dirtyCount})
            </button>
          )}
          {isUpdateMode && (
            <button
              type="button"
              disabled={!canEdit || dirtyCount === 0 || saving}
              onClick={() => void handleSaveAllDrafts()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-50 rounded-lg"
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {saving
                  ? tx('Saving...', 'সংরক্ষণ হচ্ছে...')
                  : tx(`Save Changes (${dirtyCount})`, `পরিবর্তন সেভ (${dirtyCount})`)}
              </span>
            </button>
          )}
          {isReportMode && (
            <>
              <button
                type="button"
                onClick={handleExportReport}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{tx('Export CSV', 'CSV ডাউনলোড')}</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{tx('Print Report', 'প্রিন্ট করুন')}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Print-only Institute Header */}
      {isReportMode && (
        <div className="hidden print:block text-center border-b border-slate-300 pb-3 mb-2">
          <div className="text-lg font-bold text-slate-900">{institute.name}</div>
          <div className="text-xs text-slate-600">{institute.address}</div>
          <div className="text-sm font-semibold text-slate-800 mt-1">{headerMeta[mode].title}</div>
          <div className="text-[11px] text-slate-500">
            {tx('Academic Year:', 'শিক্ষাবর্ষ:')} {fYear} · {tx('Class:', 'শ্রেণি:')} {fClass} ·{' '}
            {tx('Section:', 'শাখা:')} {fSection}
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`ip-anim-toast p-3 rounded-xl border text-xs flex items-center gap-2 print:hidden ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {mode !== 'stu-promo-pushback' && renderFilterBar()}

      {/* Student ID Generator Toolbar */}
      {mode === 'stu-update-id' && filteredStudents.length > 0 && canEdit && (
        <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3.5 flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-medium text-[#1e40af] mb-1">
              {tx('ID Format Pattern', 'আইডি ফরম্যাট')}
            </label>
            <select
              value={idPattern}
              onChange={(e) => {
                const next = e.target.value as 'six-digit' | 'custom-seq' | 'code-seq' | 'yr-dept-roll';
                setIdPattern(next);
                if (next === 'custom-seq' && (Number.parseInt(idStartSeq, 10) || 1) < 100000) {
                  setIdStartSeq('100001');
                } else if (next === 'six-digit' && (Number.parseInt(idStartSeq, 10) || 1) > 9999) {
                  setIdStartSeq('1');
                }
              }}
              className="px-2.5 py-1.5 text-xs bg-white border border-blue-200 rounded-lg focus:border-[#2563eb] focus:outline-none"
            >
              <option value="six-digit">{tx('YY0001 (6-Digit Numeric)', 'YY0001 (৬ সংখ্যার আইডি)')}</option>
              <option value="custom-seq">{tx('Custom 6-Digit Sequence', 'কাস্টম ৬ সংখ্যার ক্রমিক')}</option>
              <option value="code-seq">{tx('PREFIX-YY0001 (Legacy)', 'PREFIX-YY0001 (পূর্বের ফরম্যাট)')}</option>
              <option value="yr-dept-roll">{tx('YY-DEPT-ROLL', 'YY-DEPT-ROLL')}</option>
            </select>
          </div>
          {idPattern === 'code-seq' && (
            <div>
              <label className="block text-[11px] font-medium text-[#1e40af] mb-1">
                {tx('Prefix', 'প্রিফিক্স')}
              </label>
              <input
                type="text"
                value={idPrefix}
                onChange={(e) => setIdPrefix(e.target.value)}
                className="w-28 px-2.5 py-1.5 text-xs bg-white border border-blue-200 rounded-lg focus:border-[#2563eb] focus:outline-none"
              />
            </div>
          )}
          {(idPattern === 'six-digit' || idPattern === 'custom-seq' || idPattern === 'code-seq') && (
            <div>
              <label className="block text-[11px] font-medium text-[#1e40af] mb-1">
                {idPattern === 'custom-seq'
                  ? tx('Start 6-Digit ID', 'শুরুর ৬ সংখ্যার আইডি')
                  : tx('Start From', 'শুরুর নম্বর')}
              </label>
              <input
                type="number"
                min={1}
                max={idPattern === 'custom-seq' ? 999999 : 9999}
                value={idStartSeq}
                onChange={(e) => setIdStartSeq(e.target.value)}
                className="w-28 px-2.5 py-1.5 text-xs bg-white border border-blue-200 rounded-lg tabular-nums focus:border-[#2563eb] focus:outline-none"
              />
            </div>
          )}
          <button
            type="button"
            onClick={handleAutoGenerateIds}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1d4ed8] hover:bg-[#1e40af] rounded-lg"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{tx('Auto-Generate IDs', 'অটো আইডি তৈরি করুন')}</span>
          </button>
        </div>
      )}

      {/* Bulk Status Toolbar */}
      {mode === 'stu-update-status' && filteredStudents.length > 0 && canEdit && (
        <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-medium text-[#1e40af] tabular-nums">
            {tx(`Selected: ${selectedIds.size} student(s)`, `নির্বাচিত: ${selectedIds.size} জন শিক্ষার্থী`)}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={bulkStatusNote}
              onChange={(e) => setBulkStatusNote(e.target.value)}
              placeholder={tx('Optional status note (e.g. TC issued)', 'ঐচ্ছিক নোট (যেমন: টিসি প্রদান)')}
              className="px-2.5 py-1.5 text-xs bg-white border border-blue-200 rounded-lg w-full sm:w-56 focus:border-[#2563eb] focus:outline-none"
            />
            <button
              type="button"
              disabled={!selectedIds.size}
              onClick={() => handleBulkToggleStatus('active')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 rounded-lg"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>{tx('Set Active', 'সক্রিয় করুন')}</span>
            </button>
            <button
              type="button"
              disabled={!selectedIds.size || deleting}
              onClick={() => handleBulkToggleStatus('inactive')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-40 rounded-lg cursor-pointer"
            >
              <UserX className="w-3.5 h-3.5" />
              <span>{tx('Set Inactive', 'নিষ্ক্রিয় করুন')}</span>
            </button>
            <button
              type="button"
              disabled={!selectedIds.size || deleting}
              onClick={() => setDeleteConfirmIds(Array.from(selectedIds))}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-40 rounded-lg cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{tx('Delete', 'ডিলিট করুন')}</span>
            </button>
          </div>
        </div>
      )}

      {/* ================= UPDATE SCREENS ================= */}
      {isUpdateMode &&
        (filteredStudents.length === 0 ? (
          renderEmptyState()
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="md:hidden divide-y divide-slate-200">
              {mode === 'stu-update-basic' &&
                filteredStudents.map((s) => (
                  <div key={s.id} className={`p-3.5 space-y-2 text-xs ${drafts[s.id] ? 'bg-blue-50/40' : ''}`}>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Student ID (6 Digits)', 'শিক্ষার্থীর আইডি (৬ সংখ্যা)')}</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          disabled={!canEdit}
                          value={getFieldValue(s, 'studentCode')}
                          onChange={(e) =>
                            setDraftField(
                              s.id,
                              'studentCode',
                              e.target.value.replace(/\D/g, '').slice(0, 6)
                            )
                          }
                          placeholder="260001"
                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Roll', 'রোল')}</label>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={getFieldValue(s, 'roll')}
                          onChange={(e) => setDraftField(s.id, 'roll', e.target.value)}
                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white font-mono-num"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Student Name', 'শিক্ষার্থীর নাম')}</label>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={getFieldValue(s, 'name')}
                          onChange={(e) => setDraftField(s.id, 'name', e.target.value)}
                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx("Father's Name", 'পিতার নাম')}</label>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={getFieldValue(s, 'fatherName') || ''}
                          onChange={(e) => setDraftField(s.id, 'fatherName', e.target.value)}
                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx("Mother's Name", 'মাতার নাম')}</label>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={getFieldValue(s, 'motherName') || ''}
                          onChange={(e) => setDraftField(s.id, 'motherName', e.target.value)}
                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Date of Birth', 'জন্ম তারিখ')}</label>
                        <input
                          type="date"
                          disabled={!canEdit}
                          value={getFieldValue(s, 'dateOfBirth') || ''}
                          onChange={(e) => setDraftField(s.id, 'dateOfBirth', e.target.value)}
                          className="w-full px-2 py-1.5 border border-slate-200 rounded-lg bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Gender', 'জেন্ডার')}</label>
                        <select
                          disabled={!canEdit}
                          value={getFieldValue(s, 'gender') === 'Female' ? 'Female' : 'Male'}
                          onChange={(e) => setDraftField(s.id, 'gender', e.target.value as StudentGender)}
                          className="w-full px-2 py-1.5 border border-slate-200 rounded-lg bg-white"
                        >
                          {GENDERS.map((g) => <option key={g} value={g}>{g}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Religion', 'ধর্ম')}</label>
                        <select
                          disabled={!canEdit}
                          value={
                            RELIGIONS.includes(getFieldValue(s, 'religion'))
                              ? getFieldValue(s, 'religion')
                              : 'Islam'
                          }
                          onChange={(e) => setDraftField(s.id, 'religion', e.target.value as StudentReligion)}
                          className="w-full px-2 py-1.5 border border-slate-200 rounded-lg bg-white"
                        >
                          {RELIGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Mobile Number', 'মোবাইল নাম্বার')}</label>
                        <input
                          type="text"
                          inputMode="tel"
                          disabled={!canEdit}
                          value={getFieldValue(s, 'guardianPhone')}
                          onChange={(e) => setDraftField(s.id, 'guardianPhone', e.target.value)}
                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono-num bg-white"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Address', 'অ্যাড্রেস')}</label>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={getFieldValue(s, 'presentAddress') || ''}
                          onChange={(e) => setDraftField(s.id, 'presentAddress', e.target.value)}
                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                        />
                      </div>
                    </div>
                  </div>
                ))}

              {mode === 'stu-update-academic' &&
                filteredStudents.map((s) => (
                  <div key={s.id} className={`p-3.5 space-y-2 text-xs ${drafts[s.id] ? 'bg-blue-50/40' : ''}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{s.name}</span>
                      <span className="font-mono-num text-[11px] text-slate-500">{s.studentCode}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Roll', 'রোল')}</label>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={getFieldValue(s, 'roll')}
                          onChange={(e) => setDraftField(s.id, 'roll', e.target.value)}
                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Year', 'বর্ষ')}</label>
                        <select
                          disabled={!canEdit}
                          value={getFieldValue(s, 'academicYear')}
                          onChange={(e) => setDraftField(s.id, 'academicYear', e.target.value)}
                          className="w-full px-2 py-1.5 border border-slate-200 rounded-lg bg-white"
                        >
                          {masterConfig.academicYears.map((y) => <option key={y} value={y}>{y}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Session', 'সেশন')}</label>
                        <select
                          disabled={!canEdit}
                          value={getFieldValue(s, 'session')}
                          onChange={(e) => setDraftField(s.id, 'session', e.target.value)}
                          className="w-full px-2 py-1.5 border border-slate-200 rounded-lg bg-white"
                        >
                          {masterConfig.sessions.map((ss) => <option key={ss} value={ss}>{ss}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Department', 'বিভাগ')}</label>
                        <select
                          disabled={!canEdit}
                          value={getFieldValue(s, 'department')}
                          onChange={(e) => setDraftField(s.id, 'department', e.target.value)}
                          className="w-full px-2 py-1.5 border border-slate-200 rounded-lg bg-white"
                        >
                          {masterConfig.departments.map((d) => <option key={d} value={d}>{d}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Class', 'শ্রেণি')}</label>
                        <select
                          disabled={!canEdit}
                          value={getFieldValue(s, 'className')}
                          onChange={(e) => setDraftField(s.id, 'className', e.target.value)}
                          className="w-full px-2 py-1.5 border border-slate-200 rounded-lg bg-white"
                        >
                          {masterConfig.classes.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Shift', 'শিফট')}</label>
                        <select
                          disabled={!canEdit}
                          value={getFieldValue(s, 'shift')}
                          onChange={(e) => setDraftField(s.id, 'shift', e.target.value)}
                          className="w-full px-2 py-1.5 border border-slate-200 rounded-lg bg-white"
                        >
                          {masterConfig.shifts.map((sh) => <option key={sh} value={sh}>{sh}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Section', 'শাখা')}</label>
                        <select
                          disabled={!canEdit}
                          value={getFieldValue(s, 'section')}
                          onChange={(e) => setDraftField(s.id, 'section', e.target.value)}
                          className="w-full px-2 py-1.5 border border-slate-200 rounded-lg bg-white"
                        >
                          {masterConfig.sections.map((sec) => <option key={sec} value={sec}>{sec}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Group', 'গ্রুপ')}</label>
                        <select
                          disabled={!canEdit}
                          value={getFieldValue(s, 'group')}
                          onChange={(e) => setDraftField(s.id, 'group', e.target.value)}
                          className="w-full px-2 py-1.5 border border-slate-200 rounded-lg bg-white"
                        >
                          {masterConfig.groups.map((g) => <option key={g} value={g}>{g}</option>)}
                        </select>
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Category', 'ক্যাটাগরি')}</label>
                        <select
                          disabled={!canEdit}
                          value={getFieldValue(s, 'category')}
                          onChange={(e) => setDraftField(s.id, 'category', e.target.value as StudentCategory)}
                          className="w-full px-2 py-1.5 border border-slate-200 rounded-lg bg-white"
                        >
                          {CATEGORIES.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
                        </select>
                      </div>
                    </div>
                  </div>
                ))}

              {mode === 'stu-update-id' &&
                filteredStudents.map((s) => (
                  <div key={s.id} className={`p-3.5 space-y-2 text-xs ${drafts[s.id] ? 'bg-blue-50/40' : ''}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900">{s.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {tx('Roll', 'রোল')} {s.roll} · {s.className} ({s.section}) · {s.shift}
                        </div>
                      </div>
                      <span className="font-mono-num text-[11px] text-slate-500">{s.studentCode}</span>
                    </div>
                    <input
                      type="text"
                      inputMode={idPattern === 'six-digit' || idPattern === 'custom-seq' ? 'numeric' : 'text'}
                      maxLength={idPattern === 'six-digit' || idPattern === 'custom-seq' ? 6 : 24}
                      disabled={!canEdit}
                      value={getFieldValue(s, 'studentCode')}
                      onChange={(e) =>
                        setDraftField(
                          s.id,
                          'studentCode',
                          idPattern === 'six-digit' || idPattern === 'custom-seq'
                            ? e.target.value.replace(/\D/g, '').slice(0, 6)
                            : e.target.value
                        )
                      }
                      placeholder="260001"
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-mono-num"
                    />
                  </div>
                ))}

              {mode === 'stu-update-other' &&
                filteredStudents.map((s) => (
                  <div key={s.id} className={`p-3.5 space-y-2 text-xs ${drafts[s.id] ? 'bg-blue-50/40' : ''}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{s.name}</span>
                      <span className="font-mono-num text-[11px] text-slate-500">
                        {tx('Roll', 'রোল')} {s.roll} · {s.studentCode}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Father Name', 'পিতার নাম')}</label>
                        <input type="text" disabled={!canEdit} value={getFieldValue(s, 'fatherName') || ''} onChange={(e) => setDraftField(s.id, 'fatherName', e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white" />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Mother Name', 'মাতার নাম')}</label>
                        <input type="text" disabled={!canEdit} value={getFieldValue(s, 'motherName') || ''} onChange={(e) => setDraftField(s.id, 'motherName', e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white" />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Birth Reg No', 'জন্ম নিবন্ধন নং')}</label>
                        <input type="text" disabled={!canEdit} value={getFieldValue(s, 'birthRegNo') || ''} onChange={(e) => setDraftField(s.id, 'birthRegNo', e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white font-mono-num" />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Present Address', 'বর্তমান ঠিকানা')}</label>
                        <input type="text" disabled={!canEdit} value={getFieldValue(s, 'presentAddress') || ''} onChange={(e) => setDraftField(s.id, 'presentAddress', e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white" />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Permanent Address', 'স্থায়ী ঠিকানা')}</label>
                        <input type="text" disabled={!canEdit} value={getFieldValue(s, 'permanentAddress') || ''} onChange={(e) => setDraftField(s.id, 'permanentAddress', e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white" />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Previous School', 'পূর্ববর্তী বিদ্যালয়')}</label>
                        <input type="text" disabled={!canEdit} value={getFieldValue(s, 'previousSchool') || ''} onChange={(e) => setDraftField(s.id, 'previousSchool', e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white" />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Email', 'ইমেইল')}</label>
                        <input type="email" disabled={!canEdit} value={getFieldValue(s, 'email') || ''} onChange={(e) => setDraftField(s.id, 'email', e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white" />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Notes', 'মন্তব্য')}</label>
                        <input type="text" disabled={!canEdit} value={getFieldValue(s, 'notes') || ''} onChange={(e) => setDraftField(s.id, 'notes', e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white" />
                      </div>
                    </div>
                  </div>
                ))}

              {mode === 'stu-update-status' && (
                <>
                  <div className="px-3.5 py-2.5 bg-slate-50 flex items-center justify-between text-xs font-semibold text-slate-600">
                    <label className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={filteredStudents.length > 0 && selectedIds.size === filteredStudents.length}
                        onChange={() => toggleSelectAll(filteredStudents)}
                      />
                      <span>{tx('Select All', 'সব নির্বাচন')}</span>
                    </label>
                    <span>{filteredStudents.length}</span>
                  </div>
                  {filteredStudents.map((s) => {
                    const st = getFieldValue(s, 'status');
                    return (
                      <div key={s.id} className={`p-3.5 space-y-2 text-xs ${drafts[s.id] ? 'bg-blue-50/40' : ''}`}>
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={selectedIds.has(s.id)}
                              onChange={() => toggleSelectOne(s.id)}
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 truncate">{s.name}</div>
                              <div className="text-[11px] text-slate-500 font-mono-num">
                                {tx('Roll', 'রোল')} {s.roll} · {s.studentCode} · {s.className} ({s.section})
                              </div>
                            </div>
                          </label>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <select
                              disabled={!canEdit}
                              value={st}
                              onChange={(e) => setDraftField(s.id, 'status', e.target.value as 'active' | 'inactive')}
                              className={`px-2 py-1 border rounded-lg font-semibold ${
                                st === 'active'
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                  : 'bg-rose-50 border-rose-200 text-rose-700'
                              }`}
                            >
                              <option value="active">{tx('Active', 'সক্রিয়')}</option>
                              <option value="inactive">{tx('Inactive', 'নিষ্ক্রিয়')}</option>
                            </select>
                            {canEdit && (
                              <button
                                type="button"
                                disabled={deleting}
                                onClick={() => setDeleteConfirmIds([s.id])}
                                title={tx('Delete student', 'ডিলিট করুন')}
                                aria-label={tx('Delete student', 'ডিলিট করুন')}
                                className="inline-flex items-center justify-center p-1.5 border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg disabled:opacity-40 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={getFieldValue(s, 'statusNote') || ''}
                          onChange={(e) => setDraftField(s.id, 'statusNote', e.target.value)}
                          placeholder={tx('Reason / remark...', 'কারণ / মন্তব্য...')}
                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white"
                        />
                      </div>
                    );
                  })}
                </>
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              {mode === 'stu-update-basic' && (
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 min-w-[110px]">{tx('ID', 'আইডি')}</th>
                      <th className="px-3 py-2.5 w-20">{tx('Roll', 'রোল')}</th>
                      <th className="px-3 py-2.5 min-w-[155px]">{tx('Student Name', 'শিক্ষার্থীর নাম')}</th>
                      <th className="px-3 py-2.5 min-w-[140px]">{tx("Father's Name", 'পিতার নাম')}</th>
                      <th className="px-3 py-2.5 min-w-[140px]">{tx("Mother's Name", 'মাতার নাম')}</th>
                      <th className="px-3 py-2.5">{tx('DOB', 'জন্ম তারিখ')}</th>
                      <th className="px-3 py-2.5">{tx('Gender', 'জেন্ডার')}</th>
                      <th className="px-3 py-2.5">{tx('Religion', 'ধর্ম')}</th>
                      <th className="px-3 py-2.5 min-w-[125px]">{tx('Mobile', 'মোবাইল')}</th>
                      <th className="px-3 py-2.5 min-w-[160px]">{tx('Address', 'অ্যাড্রেস')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStudents.map((s) => {
                      const isDirty = Boolean(drafts[s.id]);
                      return (
                        <tr key={s.id} className={isDirty ? 'bg-blue-50/40' : 'hover:bg-slate-50/60'}>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              disabled={!canEdit}
                              value={getFieldValue(s, 'studentCode')}
                              onChange={(e) =>
                                setDraftField(
                                  s.id,
                                  'studentCode',
                                  e.target.value.replace(/\D/g, '').slice(0, 6)
                                )
                              }
                              placeholder="260001"
                              className="w-24 px-2 py-1 border border-slate-200 rounded bg-white font-mono-num focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={getFieldValue(s, 'roll')}
                              onChange={(e) => setDraftField(s.id, 'roll', e.target.value)}
                              className="w-16 px-2 py-1 border border-slate-200 rounded bg-white font-mono-num focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={getFieldValue(s, 'name')}
                              onChange={(e) => setDraftField(s.id, 'name', e.target.value)}
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={getFieldValue(s, 'fatherName') || ''}
                              onChange={(e) => setDraftField(s.id, 'fatherName', e.target.value)}
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={getFieldValue(s, 'motherName') || ''}
                              onChange={(e) => setDraftField(s.id, 'motherName', e.target.value)}
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="date"
                              disabled={!canEdit}
                              value={getFieldValue(s, 'dateOfBirth') || ''}
                              onChange={(e) => setDraftField(s.id, 'dateOfBirth', e.target.value)}
                              className="px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <select
                              disabled={!canEdit}
                              value={getFieldValue(s, 'gender') === 'Female' ? 'Female' : 'Male'}
                              onChange={(e) => setDraftField(s.id, 'gender', e.target.value as StudentGender)}
                              className="px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            >
                              {GENDERS.map((g) => (
                                <option key={g} value={g}>{g}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <select
                              disabled={!canEdit}
                              value={
                                RELIGIONS.includes(getFieldValue(s, 'religion'))
                                  ? getFieldValue(s, 'religion')
                                  : 'Islam'
                              }
                              onChange={(e) => setDraftField(s.id, 'religion', e.target.value as StudentReligion)}
                              className="px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            >
                              {RELIGIONS.map((r) => (
                                <option key={r} value={r}>{r}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              inputMode="tel"
                              disabled={!canEdit}
                              value={getFieldValue(s, 'guardianPhone')}
                              onChange={(e) => setDraftField(s.id, 'guardianPhone', e.target.value)}
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white font-mono-num focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={getFieldValue(s, 'presentAddress') || ''}
                              onChange={(e) => setDraftField(s.id, 'presentAddress', e.target.value)}
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}

              {mode === 'stu-update-academic' && (
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 min-w-[150px]">{tx('Student', 'শিক্ষার্থী')}</th>
                      <th className="px-3 py-2.5 w-20">{tx('Roll', 'রোল')}</th>
                      <th className="px-3 py-2.5">{tx('Year', 'বর্ষ')}</th>
                      <th className="px-3 py-2.5">{tx('Session', 'সেশন')}</th>
                      <th className="px-3 py-2.5">{tx('Department', 'বিভাগ')}</th>
                      <th className="px-3 py-2.5">{tx('Class', 'শ্রেণি')}</th>
                      <th className="px-3 py-2.5">{tx('Shift', 'শিফট')}</th>
                      <th className="px-3 py-2.5">{tx('Section', 'শাখা')}</th>
                      <th className="px-3 py-2.5">{tx('Group', 'গ্রুপ')}</th>
                      <th className="px-3 py-2.5">{tx('Category', 'ক্যাটাগরি')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStudents.map((s) => {
                      const isDirty = Boolean(drafts[s.id]);
                      return (
                        <tr key={s.id} className={isDirty ? 'bg-blue-50/40' : 'hover:bg-slate-50/60'}>
                          <td className="px-3 py-2">
                            <div className="font-semibold text-slate-900">{s.name}</div>
                            <div className="text-[11px] text-slate-500 font-mono-num">{s.studentCode}</div>
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={getFieldValue(s, 'roll')}
                              onChange={(e) => setDraftField(s.id, 'roll', e.target.value)}
                              className="w-16 px-2 py-1 border border-slate-200 rounded bg-white font-mono-num focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <select
                              disabled={!canEdit}
                              value={getFieldValue(s, 'academicYear')}
                              onChange={(e) => setDraftField(s.id, 'academicYear', e.target.value)}
                              className="px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            >
                              {masterConfig.academicYears.map((y) => (
                                <option key={y} value={y}>{y}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <select
                              disabled={!canEdit}
                              value={getFieldValue(s, 'session')}
                              onChange={(e) => setDraftField(s.id, 'session', e.target.value)}
                              className="px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            >
                              {masterConfig.sessions.map((ss) => (
                                <option key={ss} value={ss}>{ss}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <select
                              disabled={!canEdit}
                              value={getFieldValue(s, 'department')}
                              onChange={(e) => setDraftField(s.id, 'department', e.target.value)}
                              className="px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            >
                              {masterConfig.departments.map((d) => (
                                <option key={d} value={d}>{d}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <select
                              disabled={!canEdit}
                              value={getFieldValue(s, 'className')}
                              onChange={(e) => setDraftField(s.id, 'className', e.target.value)}
                              className="px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            >
                              {masterConfig.classes.map((c) => (
                                <option key={c} value={c}>{c}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <select
                              disabled={!canEdit}
                              value={getFieldValue(s, 'shift')}
                              onChange={(e) => setDraftField(s.id, 'shift', e.target.value)}
                              className="px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            >
                              {masterConfig.shifts.map((sh) => (
                                <option key={sh} value={sh}>{sh}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <select
                              disabled={!canEdit}
                              value={getFieldValue(s, 'section')}
                              onChange={(e) => setDraftField(s.id, 'section', e.target.value)}
                              className="px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            >
                              {masterConfig.sections.map((sec) => (
                                <option key={sec} value={sec}>{sec}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <select
                              disabled={!canEdit}
                              value={getFieldValue(s, 'group')}
                              onChange={(e) => setDraftField(s.id, 'group', e.target.value)}
                              className="px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            >
                              {masterConfig.groups.map((g) => (
                                <option key={g} value={g}>{g}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <select
                              disabled={!canEdit}
                              value={getFieldValue(s, 'category')}
                              onChange={(e) =>
                                setDraftField(s.id, 'category', e.target.value as StudentCategory)
                              }
                              className="px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            >
                              {CATEGORIES.map((cat) => (
                                <option key={cat} value={cat}>{cat}</option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}

              {mode === 'stu-update-id' && (
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 w-14">#</th>
                      <th className="px-3 py-2.5">{tx('Roll', 'রোল')}</th>
                      <th className="px-3 py-2.5">{tx('Student Name', 'শিক্ষার্থীর নাম')}</th>
                      <th className="px-3 py-2.5">{tx('Class / Section', 'শ্রেণি / শাখা')}</th>
                      <th className="px-3 py-2.5">{tx('Current ID', 'বর্তমান আইডি')}</th>
                      <th className="px-3 py-2.5 min-w-[210px]">{tx('New Student ID', 'নতুন শিক্ষার্থী আইডি')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStudents.map((s, idx) => {
                      const isDirty = Boolean(drafts[s.id]);
                      return (
                        <tr key={s.id} className={isDirty ? 'bg-blue-50/40' : 'hover:bg-slate-50/60'}>
                          <td className="px-3 py-2 text-slate-400 tabular-nums">{idx + 1}</td>
                          <td className="px-3 py-2 font-mono-num font-semibold text-slate-700">{s.roll}</td>
                          <td className="px-3 py-2 font-semibold text-slate-900">{s.name}</td>
                          <td className="px-3 py-2 text-slate-600">
                            {s.className} ({s.section}) · {s.shift}
                          </td>
                          <td className="px-3 py-2 font-mono-num text-slate-500">{s.studentCode}</td>
                          <td className="px-3 py-1.5">
                            <input
                              type="text"
                              inputMode={idPattern === 'six-digit' || idPattern === 'custom-seq' ? 'numeric' : 'text'}
                              maxLength={idPattern === 'six-digit' || idPattern === 'custom-seq' ? 6 : 24}
                              disabled={!canEdit}
                              value={getFieldValue(s, 'studentCode')}
                              onChange={(e) =>
                                setDraftField(
                                  s.id,
                                  'studentCode',
                                  idPattern === 'six-digit' || idPattern === 'custom-seq'
                                    ? e.target.value.replace(/\D/g, '').slice(0, 6)
                                    : e.target.value
                                )
                              }
                              placeholder="260001"
                              className="w-full max-w-[220px] px-2.5 py-1 border border-slate-200 rounded bg-white font-mono-num focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}

              {mode === 'stu-update-other' && (
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 min-w-[140px]">{tx('Student', 'শিক্ষার্থী')}</th>
                      <th className="px-3 py-2.5 min-w-[140px]">{tx('Father Name', 'পিতার নাম')}</th>
                      <th className="px-3 py-2.5 min-w-[140px]">{tx('Mother Name', 'মাতার নাম')}</th>
                      <th className="px-3 py-2.5 min-w-[140px]">{tx('Birth Reg No', 'জন্ম নিবন্ধন নং')}</th>
                      <th className="px-3 py-2.5 min-w-[160px]">{tx('Present Address', 'বর্তমান ঠিকানা')}</th>
                      <th className="px-3 py-2.5 min-w-[160px]">{tx('Permanent Address', 'স্থায়ী ঠিকানা')}</th>
                      <th className="px-3 py-2.5 min-w-[140px]">{tx('Previous School', 'পূর্ববর্তী বিদ্যালয়')}</th>
                      <th className="px-3 py-2.5 min-w-[150px]">{tx('Email', 'ইমেইল')}</th>
                      <th className="px-3 py-2.5 min-w-[140px]">{tx('Notes', 'মন্তব্য')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStudents.map((s) => {
                      const isDirty = Boolean(drafts[s.id]);
                      return (
                        <tr key={s.id} className={isDirty ? 'bg-blue-50/40' : 'hover:bg-slate-50/60'}>
                          <td className="px-3 py-2">
                            <div className="font-semibold text-slate-900">{s.name}</div>
                            <div className="text-[11px] text-slate-500 font-mono-num">
                              {tx('Roll', 'রোল')} {s.roll} · {s.studentCode}
                            </div>
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={getFieldValue(s, 'fatherName') || ''}
                              onChange={(e) => setDraftField(s.id, 'fatherName', e.target.value)}
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={getFieldValue(s, 'motherName') || ''}
                              onChange={(e) => setDraftField(s.id, 'motherName', e.target.value)}
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={getFieldValue(s, 'birthRegNo') || ''}
                              onChange={(e) => setDraftField(s.id, 'birthRegNo', e.target.value)}
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white font-mono-num focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={getFieldValue(s, 'presentAddress') || ''}
                              onChange={(e) => setDraftField(s.id, 'presentAddress', e.target.value)}
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={getFieldValue(s, 'permanentAddress') || ''}
                              onChange={(e) => setDraftField(s.id, 'permanentAddress', e.target.value)}
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={getFieldValue(s, 'previousSchool') || ''}
                              onChange={(e) => setDraftField(s.id, 'previousSchool', e.target.value)}
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="email"
                              disabled={!canEdit}
                              value={getFieldValue(s, 'email') || ''}
                              onChange={(e) => setDraftField(s.id, 'email', e.target.value)}
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={getFieldValue(s, 'notes') || ''}
                              onChange={(e) => setDraftField(s.id, 'notes', e.target.value)}
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}

              {mode === 'stu-update-status' && (
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 w-10">
                        <input
                          type="checkbox"
                          checked={
                            filteredStudents.length > 0 &&
                            selectedIds.size === filteredStudents.length
                          }
                          onChange={() => toggleSelectAll(filteredStudents)}
                        />
                      </th>
                      <th className="px-3 py-2.5">{tx('Roll', 'রোল')}</th>
                      <th className="px-3 py-2.5">{tx('ID', 'আইডি')}</th>
                      <th className="px-3 py-2.5">{tx('Student Name', 'শিক্ষার্থীর নাম')}</th>
                      <th className="px-3 py-2.5">{tx('Class / Section', 'শ্রেণি / শাখা')}</th>
                      <th className="px-3 py-2.5">{tx('Status', 'স্ট্যাটাস')}</th>
                      <th className="px-3 py-2.5 min-w-[200px]">{tx('Status Note', 'কারণ / নোট')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStudents.map((s) => {
                      const isDirty = Boolean(drafts[s.id]);
                      const st = getFieldValue(s, 'status');
                      return (
                        <tr key={s.id} className={isDirty ? 'bg-blue-50/40' : 'hover:bg-slate-50/60'}>
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={selectedIds.has(s.id)}
                              onChange={() => toggleSelectOne(s.id)}
                            />
                          </td>
                          <td className="px-3 py-2 font-mono-num font-semibold text-slate-700">{s.roll}</td>
                          <td className="px-3 py-2 font-mono-num text-slate-500">{s.studentCode}</td>
                          <td className="px-3 py-2 font-semibold text-slate-900">{s.name}</td>
                          <td className="px-3 py-2 text-slate-600">
                            {s.className} ({s.section})
                          </td>
                          <td className="px-3 py-1.5">
                            <div className="inline-flex items-center gap-1.5">
                              <select
                                disabled={!canEdit}
                                value={st}
                                onChange={(e) =>
                                  setDraftField(s.id, 'status', e.target.value as 'active' | 'inactive')
                                }
                                className={`px-2 py-1 border rounded font-semibold focus:outline-none ${
                                  st === 'active'
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                    : 'bg-rose-50 border-rose-200 text-rose-700'
                                }`}
                              >
                                <option value="active">{tx('Active', 'সক্রিয়')}</option>
                                <option value="inactive">{tx('Inactive', 'নিষ্ক্রিয়')}</option>
                              </select>
                              {canEdit && (
                                <button
                                  type="button"
                                  disabled={deleting}
                                  onClick={() => setDeleteConfirmIds([s.id])}
                                  title={tx('Delete student', 'ডিলিট করুন')}
                                  className="inline-flex items-center gap-1 px-2 py-1 border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded text-[11px] font-semibold disabled:opacity-40 cursor-pointer whitespace-nowrap"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>{tx('Delete', 'ডিলিট')}</span>
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-1.5">
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={getFieldValue(s, 'statusNote') || ''}
                              onChange={(e) => setDraftField(s.id, 'statusNote', e.target.value)}
                              placeholder={tx('Reason / remark...', 'কারণ / মন্তব্য...')}
                              className="w-full px-2.5 py-1 border border-slate-200 rounded bg-white focus:border-[#2563eb] focus:outline-none"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        ))}

      {/* ================= PROMOTION SCREENS ================= */}
      {isPromotionMode && (
        <>
          <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#1e40af] flex items-center gap-1.5">
                <ArrowRight className="w-4 h-4" />
                <span>{tx('Target Promotion Destination', 'পরবর্তী শ্রেণির গন্তব্য সেটআপ')}</span>
              </div>
              {mode === 'stu-promo-merit' ? (
                <div className="flex flex-wrap items-center gap-2">
                  {promoExamOptions.length > 0 && (
                    <>
                      <select
                        value={promoExamId}
                        onChange={(e) => setPromoExamId(e.target.value)}
                        className="px-2.5 py-1.5 text-xs bg-white border border-blue-200 rounded-lg"
                      >
                        {promoExamOptions.map((ex) => (
                          <option key={ex.id} value={ex.id}>
                            {ex.title} ({ex.academicYear})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={loadingExamResult || filteredStudents.length === 0}
                        onClick={() => void handleLoadAndFillFromExamResult()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-50 rounded-lg"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>
                          {loadingExamResult
                            ? tx('Loading Result...', 'ফলাফল লোড হচ্ছে...')
                            : tx('Load Result & Auto-Fill', 'ফলাফল থেকে অটো-ফিল')}
                        </span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={handleAutoAssignMeritRolls}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1d4ed8] bg-white border border-blue-200 hover:bg-blue-100/60 rounded-lg"
                  >
                    <Award className="w-3.5 h-3.5" />
                    <span>{tx('Auto-Assign Roll by Merit', 'মেধাক্রম অনুযায়ী রোল বসান')}</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-3 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      checked={rollModeWithout === 'keep'}
                      onChange={() => setRollModeWithout('keep')}
                    />
                    <span>{tx('Keep current roll', 'বর্তমান রোল রাখুন')}</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      checked={rollModeWithout === 'sequential'}
                      onChange={() => setRollModeWithout('sequential')}
                    />
                    <span>{tx('Sequential roll from 1', '১ থেকে ক্রমিক রোল')}</span>
                  </label>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  {tx('Target Year', 'নতুন বর্ষ')}
                </label>
                <select
                  value={tYear}
                  onChange={(e) => setTYear(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-blue-200 rounded-lg"
                >
                  {masterConfig.academicYears.map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  {tx('Session', 'সেশন')}
                </label>
                <select
                  value={tSession}
                  onChange={(e) => setTSession(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-blue-200 rounded-lg"
                >
                  {masterConfig.sessions.map((ss) => (
                    <option key={ss} value={ss}>{ss}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  {tx('Department', 'বিভাগ')}
                </label>
                <select
                  value={tDept}
                  onChange={(e) => setTDept(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-blue-200 rounded-lg"
                >
                  {masterConfig.departments.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  {tx('Target Class', 'নতুন শ্রেণি')}
                </label>
                <select
                  value={tClass}
                  onChange={(e) => setTClass(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-blue-200 rounded-lg"
                >
                  {masterConfig.classes.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  {tx('Shift', 'শিফট')}
                </label>
                <select
                  value={tShift}
                  onChange={(e) => setTShift(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-blue-200 rounded-lg"
                >
                  {masterConfig.shifts.map((sh) => (
                    <option key={sh} value={sh}>{sh}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  {tx('Section', 'শাখা')}
                </label>
                <select
                  value={tSection}
                  onChange={(e) => setTSection(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-blue-200 rounded-lg"
                >
                  {masterConfig.sections.map((sec) => (
                    <option key={sec} value={sec}>{sec}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  {tx('Group', 'গ্রুপ')}
                </label>
                <select
                  value={tGroup}
                  onChange={(e) => setTGroup(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-blue-200 rounded-lg"
                >
                  {masterConfig.groups.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-blue-200/70">
              <span className="text-xs text-[#1e40af] font-medium tabular-nums">
                {tx(
                  `Selected ${selectedIds.size} of ${filteredStudents.length} active student(s)`,
                  `${filteredStudents.length} জন সক্রিয় শিক্ষার্থীর মধ্যে ${selectedIds.size} জন নির্বাচিত`
                )}
              </span>
              <button
                type="button"
                disabled={!canEdit || selectedIds.size === 0 || saving}
                onClick={() => void handleExecutePromotion()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-50 rounded-lg"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>
                  {saving
                    ? tx('Promoting...', 'প্রমোশন হচ্ছে...')
                    : tx(`Promote Selected (${selectedIds.size})`, `উত্তীর্ণ করুন (${selectedIds.size})`)}
                </span>
              </button>
            </div>
          </div>

          {filteredStudents.length === 0 ? (
            renderEmptyState()
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="md:hidden divide-y divide-slate-200">
                <div className="px-3.5 py-2.5 bg-slate-50 flex items-center justify-between text-xs font-semibold text-slate-600">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={filteredStudents.length > 0 && selectedIds.size === filteredStudents.length}
                      onChange={() => toggleSelectAll(filteredStudents)}
                    />
                    <span>{tx('Select All Students', 'সব শিক্ষার্থী নির্বাচন')}</span>
                  </label>
                  <span>{filteredStudents.length}</span>
                </div>
                {filteredStudents.map((s, idx) => {
                  const entry = meritInputs[s.id] || { merit: '', gpa: '', newRoll: s.roll };
                  const isSel = selectedIds.has(s.id);
                  const chosenIndex = isSel
                    ? filteredStudents.filter((x) => selectedIds.has(x.id)).findIndex((x) => x.id === s.id)
                    : idx;
                  return (
                    <div key={s.id} className={`p-3.5 space-y-2 text-xs ${isSel ? 'bg-blue-50/40' : ''}`}>
                      <div className="flex items-start justify-between gap-2">
                        <label className="flex items-start gap-2 min-w-0">
                          <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={isSel}
                            onChange={() => toggleSelectOne(s.id)}
                          />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 flex items-center gap-1.5 flex-wrap">
                              <span>{s.name}</span>
                              {mode === 'stu-promo-merit' && loadedResultMap[s.id] && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                    loadedResultMap[s.id].passed
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-rose-50 text-rose-700'
                                  }`}
                                >
                                  {loadedResultMap[s.id].passed
                                    ? `${tx('Pass', 'উত্তীর্ণ')} #${loadedResultMap[s.id].meritPosition || '-'}`
                                    : tx('Fail', 'অনুত্তীর্ণ')}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              <span className="font-mono-num">{tx('Roll', 'রোল')} {s.roll} · {s.studentCode}</span> · {s.className} ({s.section})
                            </div>
                          </div>
                        </label>
                        {mode !== 'stu-promo-merit' && (
                          <span className="font-mono-num text-[#1d4ed8] font-bold shrink-0">
                            → {rollModeWithout === 'sequential' ? String(chosenIndex + 1) : s.roll}
                          </span>
                        )}
                      </div>
                      {mode === 'stu-promo-merit' && (
                        <div className="grid grid-cols-3 gap-2 pl-6">
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">{tx('Merit', 'মেধাক্রম')}</label>
                            <input
                              type="number"
                              min={1}
                              value={entry.merit}
                              onChange={(e) =>
                                setMeritInputs((prev) => ({
                                  ...prev,
                                  [s.id]: { ...entry, merit: e.target.value },
                                }))
                              }
                              placeholder={String(idx + 1)}
                              className="w-full px-2 py-1.5 border border-slate-200 rounded bg-white font-mono-num"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">{tx('GPA', 'জিপিএ')}</label>
                            <input
                              type="text"
                              value={entry.gpa}
                              onChange={(e) =>
                                setMeritInputs((prev) => ({
                                  ...prev,
                                  [s.id]: { ...entry, gpa: e.target.value },
                                }))
                              }
                              placeholder="5.00"
                              className="w-full px-2 py-1.5 border border-slate-200 rounded bg-white font-mono-num"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-0.5">{tx('New Roll', 'নতুন রোল')}</label>
                            <input
                              type="text"
                              value={entry.newRoll}
                              onChange={(e) =>
                                setMeritInputs((prev) => ({
                                  ...prev,
                                  [s.id]: { ...entry, newRoll: e.target.value },
                                }))
                              }
                              className="w-full px-2 py-1.5 border border-slate-200 rounded bg-white font-mono-num"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5 w-10">
                        <input
                          type="checkbox"
                          checked={
                            filteredStudents.length > 0 &&
                            selectedIds.size === filteredStudents.length
                          }
                          onChange={() => toggleSelectAll(filteredStudents)}
                        />
                      </th>
                      <th className="px-3 py-2.5">{tx('Current Roll', 'বর্তমান রোল')}</th>
                      <th className="px-3 py-2.5">{tx('Student ID', 'আইডি')}</th>
                      <th className="px-3 py-2.5">{tx('Name', 'নাম')}</th>
                      <th className="px-3 py-2.5">{tx('Current Class', 'বর্তমান শ্রেণি')}</th>
                      {mode === 'stu-promo-merit' ? (
                        <>
                          <th className="px-3 py-2.5 w-28">{tx('Merit Pos.', 'মেধাক্রম')}</th>
                          <th className="px-3 py-2.5 w-28">{tx('GPA / Score', 'জিপিএ')}</th>
                          <th className="px-3 py-2.5 w-28">{tx('New Roll', 'নতুন রোল')}</th>
                        </>
                      ) : (
                        <th className="px-3 py-2.5 w-32">{tx('Next Roll', 'পরবর্তী রোল')}</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStudents.map((s, idx) => {
                      const entry = meritInputs[s.id] || { merit: '', gpa: '', newRoll: s.roll };
                      const isSel = selectedIds.has(s.id);
                      const chosenIndex = isSel
                        ? filteredStudents
                            .filter((x) => selectedIds.has(x.id))
                            .findIndex((x) => x.id === s.id)
                        : idx;
                      return (
                        <tr key={s.id} className={isSel ? 'bg-blue-50/40' : 'hover:bg-slate-50/60'}>
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              checked={isSel}
                              onChange={() => toggleSelectOne(s.id)}
                            />
                          </td>
                          <td className="px-3 py-2 font-mono-num font-semibold text-slate-700">{s.roll}</td>
                          <td className="px-3 py-2 font-mono-num text-slate-500">{s.studentCode}</td>
                          <td className="px-3 py-2">
                            <div className="font-semibold text-slate-900 flex items-center gap-1.5 flex-wrap">
                              <span>{s.name}</span>
                              {mode === 'stu-promo-merit' && loadedResultMap[s.id] && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                    loadedResultMap[s.id].passed
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-rose-50 text-rose-700'
                                  }`}
                                >
                                  {loadedResultMap[s.id].passed
                                    ? `${tx('Pass', 'উত্তীর্ণ')} #${loadedResultMap[s.id].meritPosition || '-'}`
                                    : tx('Fail', 'অনুত্তীর্ণ')}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-slate-600">
                            {s.academicYear} · {s.className} ({s.section})
                          </td>
                          {mode === 'stu-promo-merit' ? (
                            <>
                              <td className="px-2 py-1.5">
                                <input
                                  type="number"
                                  min={1}
                                  value={entry.merit}
                                  onChange={(e) =>
                                    setMeritInputs((prev) => ({
                                      ...prev,
                                      [s.id]: { ...entry, merit: e.target.value },
                                    }))
                                  }
                                  placeholder={String(idx + 1)}
                                  className="w-20 px-2 py-1 border border-slate-200 rounded bg-white font-mono-num focus:border-[#2563eb] focus:outline-none"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="text"
                                  value={entry.gpa}
                                  onChange={(e) =>
                                    setMeritInputs((prev) => ({
                                      ...prev,
                                      [s.id]: { ...entry, gpa: e.target.value },
                                    }))
                                  }
                                  placeholder="5.00"
                                  className="w-20 px-2 py-1 border border-slate-200 rounded bg-white font-mono-num focus:border-[#2563eb] focus:outline-none"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="text"
                                  value={entry.newRoll}
                                  onChange={(e) =>
                                    setMeritInputs((prev) => ({
                                      ...prev,
                                      [s.id]: { ...entry, newRoll: e.target.value },
                                    }))
                                  }
                                  className="w-20 px-2 py-1 border border-slate-200 rounded bg-white font-mono-num focus:border-[#2563eb] focus:outline-none"
                                />
                              </td>
                            </>
                          ) : (
                            <td className="px-3 py-2 font-mono-num text-[#1d4ed8] font-semibold">
                              {rollModeWithout === 'sequential' ? String(chosenIndex + 1) : s.roll}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* ================= PROMOTION PUSHBACK ================= */}
      {mode === 'stu-promo-pushback' && (
        <div className="space-y-3">
          {loadingBatches ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-[#2563eb]" />
              <span>{tx('Loading promotion history...', 'প্রমোশন ইতিহাস লোড হচ্ছে...')}</span>
            </div>
          ) : batches.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <div className="w-11 h-11 rounded-xl bg-blue-50 text-[#2563eb] flex items-center justify-center mx-auto mb-3">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div className="text-sm font-semibold text-slate-900">
                {tx('No promotion batches recorded yet', 'এখনো কোনো প্রমোশন ইতিহাস নেই')}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                {tx(
                  'Whenever you promote students via With Merit or Without Merit, a reversible batch appears here.',
                  'মেধাক্রম সহ বা ছাড়া শিক্ষার্থী উত্তীর্ণ করলে তার পুশব্যাকযোগ্য তালিকা এখানে সংরক্ষিত থাকবে।'
                )}
              </p>
            </div>
          ) : (
            batches.map((b) => {
              const isOpen = expandedBatchId === b.id;
              return (
                <div key={b.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setExpandedBatchId(isOpen ? null : b.id)}
                      className="flex items-center gap-2.5 text-left min-w-0"
                    >
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900">
                          {b.fromSummary} → {b.toSummary}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          {new Date(b.createdAt).toLocaleString('en-US')} ·{' '}
                          {b.mode === 'with-merit'
                            ? tx('With Merit', 'মেধাক্রম সহ')
                            : tx('Without Merit', 'মেধাক্রম ছাড়া')}{' '}
                          · {b.items.length} {tx('student(s)', 'জন')}
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center gap-2">
                      {b.reverted ? (
                        <span className="px-2.5 py-1 text-[11px] font-semibold bg-slate-100 text-slate-600 rounded-md">
                          {tx('Reverted', 'ফেরত নেওয়া হয়েছে')}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={!canEdit || revertingId === b.id}
                          onClick={() => void handleRevertBatch(b.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>
                            {revertingId === b.id
                              ? tx('Reverting...', 'ফেরত নেওয়া হচ্ছে...')
                              : tx('Push Back / Revert', 'পুশব্যাক করুন')}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                  {isOpen && (
                    <div className="border-t border-slate-100 overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                          <tr>
                            <th className="px-4 py-2">{tx('ID', 'আইডি')}</th>
                            <th className="px-4 py-2">{tx('Name', 'নাম')}</th>
                            <th className="px-4 py-2">{tx('Previous Class', 'পূর্বের শ্রেণি')}</th>
                            <th className="px-4 py-2">{tx('Prev Roll', 'পূর্বের রোল')}</th>
                            <th className="px-4 py-2">{tx('New Roll', 'নতুন রোল')}</th>
                            {b.mode === 'with-merit' && (
                              <th className="px-4 py-2">{tx('Merit / GPA', 'মেধা / জিপিএ')}</th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {b.items.map((it) => (
                            <tr key={it.studentId}>
                              <td className="px-4 py-2 font-mono-num text-slate-500">{it.studentCode}</td>
                              <td className="px-4 py-2 font-medium text-slate-900">{it.studentName}</td>
                              <td className="px-4 py-2 text-slate-600">
                                {it.prevAcademicYear} · {it.prevClassName} ({it.prevSection})
                              </td>
                              <td className="px-4 py-2 font-mono-num">{it.prevRoll}</td>
                              <td className="px-4 py-2 font-mono-num text-[#1d4ed8] font-semibold">
                                {it.newRoll}
                              </td>
                              {b.mode === 'with-merit' && (
                                <td className="px-4 py-2 font-mono-num text-slate-600">
                                  {it.meritPosition ? `#${it.meritPosition}` : '-'}
                                  {it.gpa ? ` · ${it.gpa}` : ''}
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ================= REPORT SCREENS ================= */}
      {isReportMode &&
        (filteredStudents.length === 0 ? (
          renderEmptyState()
        ) : (
          <div className="space-y-4">
            {/* Summary KPI Strip */}
            {mode === 'stu-rep-total' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] text-slate-500">{tx('Total Students', 'মোট শিক্ষার্থী')}</div>
                  <div className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">{summaryTotals.total}</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] text-slate-500">{tx('Active', 'সক্রিয়')}</div>
                  <div className="text-xl font-bold text-emerald-700 tabular-nums mt-0.5">{summaryTotals.active}</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] text-slate-500">{tx('Inactive', 'নিষ্ক্রিয়')}</div>
                  <div className="text-xl font-bold text-rose-700 tabular-nums mt-0.5">{summaryTotals.inactive}</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] text-slate-500">{tx('Scholarship', 'বৃত্তিপ্রাপ্ত')}</div>
                  <div className="text-xl font-bold text-[#2563eb] tabular-nums mt-0.5">{summaryTotals.scholarship}</div>
                </div>
              </div>
            )}

            {mode === 'stu-rep-gender' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] text-slate-500">{tx('Total', 'মোট')}</div>
                  <div className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">{summaryTotals.total}</div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] text-slate-500">{tx('Male', 'ছাত্র')}</div>
                  <div className="text-xl font-bold text-[#2563eb] tabular-nums mt-0.5">
                    {summaryTotals.male}{' '}
                    <span className="text-xs font-medium text-slate-500">
                      ({summaryTotals.total ? Math.round((summaryTotals.male / summaryTotals.total) * 100) : 0}%)
                    </span>
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] text-slate-500">{tx('Female', 'ছাত্রী')}</div>
                  <div className="text-xl font-bold text-indigo-700 tabular-nums mt-0.5">
                    {summaryTotals.female}{' '}
                    <span className="text-xs font-medium text-slate-500">
                      ({summaryTotals.total ? Math.round((summaryTotals.female / summaryTotals.total) * 100) : 0}%)
                    </span>
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] text-slate-500">{tx('Other', 'অন্যান্য')}</div>
                  <div className="text-xl font-bold text-slate-700 tabular-nums mt-0.5">{summaryTotals.otherGender}</div>
                </div>
              </div>
            )}

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="md:hidden print:hidden divide-y divide-slate-200">
                {(mode === 'stu-rep-total' || mode === 'stu-rep-gender' || mode === 'stu-rep-religion') &&
                  summaryGroups.map((r) => (
                    <div key={r.key} className="p-3.5 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          {r.department} · {r.className} ({r.section})
                        </span>
                        <span className="font-bold text-[#1e40af] tabular-nums">{r.total}</span>
                      </div>
                      {mode === 'stu-rep-total' && (
                        <div className="grid grid-cols-3 gap-1.5 text-[11px] bg-slate-50 rounded-lg p-2 tabular-nums">
                          <div className="text-emerald-700">{tx('Active', 'সক্রিয়')}: <strong>{r.active}</strong></div>
                          <div className="text-rose-700">{tx('Inactive', 'নিষ্ক্রিয়')}: <strong>{r.inactive}</strong></div>
                          <div>{tx('Schol.', 'বৃত্তি')}: <strong>{r.scholarship}</strong></div>
                        </div>
                      )}
                      {mode === 'stu-rep-gender' && (
                        <div className="grid grid-cols-3 gap-1.5 text-[11px] bg-slate-50 rounded-lg p-2 tabular-nums">
                          <div className="text-[#2563eb]">{tx('Male', 'ছাত্র')}: <strong>{r.male}</strong></div>
                          <div className="text-indigo-700">{tx('Female', 'ছাত্রী')}: <strong>{r.female}</strong></div>
                          <div>{tx('Other', 'অন্যান্য')}: <strong>{r.otherGender}</strong></div>
                        </div>
                      )}
                      {mode === 'stu-rep-religion' && (
                        <div className="grid grid-cols-3 gap-1.5 text-[11px] bg-slate-50 rounded-lg p-2 tabular-nums">
                          <div>{tx('Islam', 'ইসলাম')}: <strong>{r.islam}</strong></div>
                          <div>{tx('Hindu', 'হিন্দু')}: <strong>{r.hinduism}</strong></div>
                          <div>{tx('Other', 'অন্যান্য')}: <strong>{r.christianity + r.buddhism + r.otherReligion}</strong></div>
                        </div>
                      )}
                    </div>
                  ))}
                {mode === 'stu-rep-list' &&
                  filteredStudents.map((s) => (
                    <div key={s.id} className="p-3.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-slate-900">{s.name}</div>
                          <div className="text-[11px] text-slate-500 font-mono-num">
                            {s.studentCode} · {tx('Roll', 'রোল')} {s.roll} · {s.className} ({s.section})
                          </div>
                        </div>
                        <span className={`text-[11px] font-semibold ${s.status === 'active' ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {s.status === 'active' ? tx('Active', 'সক্রিয়') : tx('Inactive', 'নিষ্ক্রিয়')}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-3 gap-y-0.5">
                        {s.fatherName && <span>{tx('Father', 'পিতা')}: {s.fatherName}</span>}
                        {s.motherName && <span>{tx('Mother', 'মাতা')}: {s.motherName}</span>}
                        {s.dateOfBirth && <span className="font-mono-num">{s.dateOfBirth}</span>}
                        <span>{s.gender} · {s.religion}</span>
                        {s.guardianPhone && <span className="font-mono-num">{s.guardianPhone}</span>}
                        {s.presentAddress && <span>{s.presentAddress}</span>}
                      </div>
                    </div>
                  ))}
              </div>
              <div className="hidden md:block print:block overflow-x-auto">
                {mode === 'stu-rep-total' && (
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5">{tx('Department', 'বিভাগ')}</th>
                        <th className="px-3 py-2.5">{tx('Class', 'শ্রেণি')}</th>
                        <th className="px-3 py-2.5">{tx('Section', 'শাখা')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Active', 'সক্রিয়')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Inactive', 'নিষ্ক্রিয়')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('General', 'সাধারণ')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Scholarship', 'বৃত্তি')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Special', 'বিশেষ')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Residential', 'আবাসিক')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Total', 'মোট')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {summaryGroups.map((r) => (
                        <tr key={r.key} className="hover:bg-slate-50/60">
                          <td className="px-3 py-2 text-slate-700">{r.department}</td>
                          <td className="px-3 py-2 font-semibold text-slate-900">{r.className}</td>
                          <td className="px-3 py-2 text-slate-600">{r.section}</td>
                          <td className="px-3 py-2 text-right text-emerald-700 font-medium">{r.active}</td>
                          <td className="px-3 py-2 text-right text-rose-700">{r.inactive}</td>
                          <td className="px-3 py-2 text-right text-slate-600">{r.general}</td>
                          <td className="px-3 py-2 text-right text-slate-600">{r.scholarship}</td>
                          <td className="px-3 py-2 text-right text-slate-600">{r.special}</td>
                          <td className="px-3 py-2 text-right text-slate-600">{r.residential}</td>
                          <td className="px-3 py-2 text-right font-bold text-slate-900">{r.total}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-blue-50/70 border-t border-blue-200 font-bold tabular-nums text-slate-900">
                      <tr>
                        <td className="px-3 py-2.5" colSpan={3}>{tx('Grand Total', 'সর্বমোট')}</td>
                        <td className="px-3 py-2.5 text-right text-emerald-700">{summaryTotals.active}</td>
                        <td className="px-3 py-2.5 text-right text-rose-700">{summaryTotals.inactive}</td>
                        <td className="px-3 py-2.5 text-right">{summaryTotals.general}</td>
                        <td className="px-3 py-2.5 text-right">{summaryTotals.scholarship}</td>
                        <td className="px-3 py-2.5 text-right">{summaryTotals.special}</td>
                        <td className="px-3 py-2.5 text-right">{summaryTotals.residential}</td>
                        <td className="px-3 py-2.5 text-right text-[#1e40af]">{summaryTotals.total}</td>
                      </tr>
                    </tfoot>
                  </table>
                )}

                {mode === 'stu-rep-gender' && (
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5">{tx('Department', 'বিভাগ')}</th>
                        <th className="px-3 py-2.5">{tx('Class', 'শ্রেণি')}</th>
                        <th className="px-3 py-2.5">{tx('Section', 'শাখা')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Male', 'ছাত্র')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Male %', 'ছাত্র %')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Female', 'ছাত্রী')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Female %', 'ছাত্রী %')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Other', 'অন্যান্য')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Total', 'মোট')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {summaryGroups.map((r) => (
                        <tr key={r.key} className="hover:bg-slate-50/60">
                          <td className="px-3 py-2 text-slate-700">{r.department}</td>
                          <td className="px-3 py-2 font-semibold text-slate-900">{r.className}</td>
                          <td className="px-3 py-2 text-slate-600">{r.section}</td>
                          <td className="px-3 py-2 text-right font-medium text-[#2563eb]">{r.male}</td>
                          <td className="px-3 py-2 text-right text-slate-500">
                            {r.total ? `${Math.round((r.male / r.total) * 100)}%` : '0%'}
                          </td>
                          <td className="px-3 py-2 text-right font-medium text-indigo-700">{r.female}</td>
                          <td className="px-3 py-2 text-right text-slate-500">
                            {r.total ? `${Math.round((r.female / r.total) * 100)}%` : '0%'}
                          </td>
                          <td className="px-3 py-2 text-right text-slate-600">{r.otherGender}</td>
                          <td className="px-3 py-2 text-right font-bold text-slate-900">{r.total}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-blue-50/70 border-t border-blue-200 font-bold tabular-nums text-slate-900">
                      <tr>
                        <td className="px-3 py-2.5" colSpan={3}>{tx('Grand Total', 'সর্বমোট')}</td>
                        <td className="px-3 py-2.5 text-right text-[#2563eb]">{summaryTotals.male}</td>
                        <td className="px-3 py-2.5 text-right">
                          {summaryTotals.total ? `${Math.round((summaryTotals.male / summaryTotals.total) * 100)}%` : '0%'}
                        </td>
                        <td className="px-3 py-2.5 text-right text-indigo-700">{summaryTotals.female}</td>
                        <td className="px-3 py-2.5 text-right">
                          {summaryTotals.total ? `${Math.round((summaryTotals.female / summaryTotals.total) * 100)}%` : '0%'}
                        </td>
                        <td className="px-3 py-2.5 text-right">{summaryTotals.otherGender}</td>
                        <td className="px-3 py-2.5 text-right text-[#1e40af]">{summaryTotals.total}</td>
                      </tr>
                    </tfoot>
                  </table>
                )}

                {mode === 'stu-rep-religion' && (
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5">{tx('Department', 'বিভাগ')}</th>
                        <th className="px-3 py-2.5">{tx('Class', 'শ্রেণি')}</th>
                        <th className="px-3 py-2.5">{tx('Section', 'শাখা')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Islam', 'ইসলাম')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Hinduism', 'হিন্দু')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Christianity', 'খ্রিস্টান')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Buddhism', 'বৌদ্ধ')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Other', 'অন্যান্য')}</th>
                        <th className="px-3 py-2.5 text-right">{tx('Total', 'মোট')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {summaryGroups.map((r) => (
                        <tr key={r.key} className="hover:bg-slate-50/60">
                          <td className="px-3 py-2 text-slate-700">{r.department}</td>
                          <td className="px-3 py-2 font-semibold text-slate-900">{r.className}</td>
                          <td className="px-3 py-2 text-slate-600">{r.section}</td>
                          <td className="px-3 py-2 text-right">{r.islam}</td>
                          <td className="px-3 py-2 text-right">{r.hinduism}</td>
                          <td className="px-3 py-2 text-right">{r.christianity}</td>
                          <td className="px-3 py-2 text-right">{r.buddhism}</td>
                          <td className="px-3 py-2 text-right">{r.otherReligion}</td>
                          <td className="px-3 py-2 text-right font-bold text-slate-900">{r.total}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-blue-50/70 border-t border-blue-200 font-bold tabular-nums text-slate-900">
                      <tr>
                        <td className="px-3 py-2.5" colSpan={3}>{tx('Grand Total', 'সর্বমোট')}</td>
                        <td className="px-3 py-2.5 text-right">{summaryTotals.islam}</td>
                        <td className="px-3 py-2.5 text-right">{summaryTotals.hinduism}</td>
                        <td className="px-3 py-2.5 text-right">{summaryTotals.christianity}</td>
                        <td className="px-3 py-2.5 text-right">{summaryTotals.buddhism}</td>
                        <td className="px-3 py-2.5 text-right">{summaryTotals.otherReligion}</td>
                        <td className="px-3 py-2.5 text-right text-[#1e40af]">{summaryTotals.total}</td>
                      </tr>
                    </tfoot>
                  </table>
                )}

                {mode === 'stu-rep-list' && (
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5 w-10">#</th>
                        <th className="px-3 py-2.5">{tx('Student ID', 'আইডি')}</th>
                        <th className="px-3 py-2.5">{tx('Roll', 'রোল')}</th>
                        <th className="px-3 py-2.5">{tx('Name', 'নাম')}</th>
                        <th className="px-3 py-2.5">{tx("Father's Name", 'পিতার নাম')}</th>
                        <th className="px-3 py-2.5">{tx("Mother's Name", 'মাতার নাম')}</th>
                        <th className="px-3 py-2.5">{tx('DOB', 'জন্ম তারিখ')}</th>
                        <th className="px-3 py-2.5">{tx('Gender', 'জেন্ডার')}</th>
                        <th className="px-3 py-2.5">{tx('Religion', 'ধর্ম')}</th>
                        <th className="px-3 py-2.5">{tx('Mobile', 'মোবাইল')}</th>
                        <th className="px-3 py-2.5">{tx('Address', 'অ্যাড্রেস')}</th>
                        <th className="px-3 py-2.5">{tx('Class / Sec', 'শ্রেণি / শাখা')}</th>
                        <th className="px-3 py-2.5">{tx('Status', 'স্ট্যাটাস')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredStudents.map((s, idx) => (
                        <tr key={s.id} className="hover:bg-slate-50/60">
                          <td className="px-3 py-2 text-slate-400 tabular-nums">{idx + 1}</td>
                          <td className="px-3 py-2 font-mono-num text-slate-700 whitespace-nowrap">{s.studentCode}</td>
                          <td className="px-3 py-2 font-mono-num font-semibold text-slate-700">{s.roll}</td>
                          <td className="px-3 py-2 font-semibold text-slate-900 whitespace-nowrap">{s.name}</td>
                          <td className="px-3 py-2 text-slate-600">{s.fatherName || s.guardianName || '-'}</td>
                          <td className="px-3 py-2 text-slate-600">{s.motherName || '-'}</td>
                          <td className="px-3 py-2 font-mono-num text-slate-600 whitespace-nowrap">{s.dateOfBirth || '-'}</td>
                          <td className="px-3 py-2 text-slate-600">{s.gender}</td>
                          <td className="px-3 py-2 text-slate-600">{s.religion}</td>
                          <td className="px-3 py-2 font-mono-num text-slate-600 whitespace-nowrap">{s.guardianPhone || '-'}</td>
                          <td className="px-3 py-2 text-slate-600">{s.presentAddress || '-'}</td>
                          <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                            {s.className} ({s.section}) · {s.shift}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`text-[11px] font-semibold ${
                                s.status === 'active' ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {s.status === 'active' ? tx('Active', 'সক্রিয়') : tx('Inactive', 'নিষ্ক্রিয়')}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        ))}

      {/* Permanent Delete Confirmation Modal */}
      {deleteConfirmIds && deleteConfirmIds.length > 0 && (() => {
        const previewStudents = students.filter((st) => deleteConfirmIds.includes(st.id));
        const count = deleteConfirmIds.length;
        return (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-md p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      {tx('Confirm Permanent Delete', 'স্থায়ীভাবে ডিলিট নিশ্চিত করুন')}
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {tx(
                        'This action cannot be undone.',
                        'ডিলিট করলে এই তথ্য আর ফিরিয়ে আনা যাবে না।'
                      )}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteConfirmIds(null)}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="bg-rose-50/60 border border-rose-200 rounded-lg p-3 text-xs text-slate-700 space-y-1 max-h-40 overflow-y-auto">
                <div className="font-semibold text-rose-800">
                  {tx(
                    `Selected ${count.toLocaleString('en-US')} student(s):`,
                    `মোট ${count.toLocaleString('en-US')} জন শিক্ষার্থী ডিলিট করা হবে:`
                  )}
                </div>
                {previewStudents.slice(0, 6).map((st) => (
                  <div key={st.id} className="font-mono-num text-[11px] text-slate-700">
                    • {st.name} ({tx('ID', 'আইডি')}: {st.studentCode}
                    {st.roll ? `, ${tx('Roll', 'রোল')}: ${st.roll}` : ''})
                  </div>
                ))}
                {previewStudents.length > 6 && (
                  <div className="text-[11px] text-slate-500">
                    {tx(
                      `+ ${previewStudents.length - 6} more`,
                      `+ আরও ${previewStudents.length - 6} জন`
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteConfirmIds(null)}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  {tx('Cancel', 'বাতিল')}
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleConfirmDelete()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>
                    {deleting
                      ? tx('Deleting...', 'ডিলিট হচ্ছে...')
                      : tx('Delete Permanently', 'স্থায়ীভাবে ডিলিট করুন')}
                  </span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
