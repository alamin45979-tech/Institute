import React, { useMemo, useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { saveExamSetupMeta } from '../services/examService';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  ClassTestMappingItem,
  ExamGeneralConfigRule,
  ExamMarkConfigItem,
  ExamSetupPayload,
  Institute,
  InstituteStats,
  SemExamSettingItem,
  SemMarkSettingItem,
  SubjectsPayload,
} from '../types/portal';
import {
  FloatingSectionCard,
  getClassSortRank,
  sortClassesSequentially,
  stripDuplicateYearSuffix,
  TealEmptyBox,
  TealPagination,
  TealSelect,
  TealSelectOption,
  TealToast,
} from './TealFormPrimitives';

export interface SemExamConfigPageProps {
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  mappingsConfig: ClassMappingsPayload | null;
  subjectsConfig: SubjectsPayload;
  examSetup: ExamSetupPayload;
  onExamSetupUpdated: (nextSetup: ExamSetupPayload, nextStats: InstituteStats) => void;
}

const MERIT_PROCESS_OPTIONS: TealSelectOption[] = [
  { value: 'Total Mark (Sequential)', label: 'Total Mark (Sequential)' },
  { value: 'GPA Wise', label: 'GPA Wise' },
  { value: 'Total Mark (Equal)', label: 'Total Mark (Equal)' },
];

const RESULT_VIEW_OPTIONS: TealSelectOption[] = [
  { value: 'Result status', label: 'Result status' },
  { value: 'GPA', label: 'GPA' },
  { value: 'Grade', label: 'Grade' },
  { value: 'Total Mark', label: 'Total Mark' },
];

const MERIT_POSITION_OPTIONS: TealSelectOption[] = [
  { value: 'Class Wise', label: 'Class Wise' },
  { value: 'Group Wise', label: 'Group Wise' },
  { value: 'Shift Wise', label: 'Shift Wise' },
  { value: 'Section Wise', label: 'Section Wise' },
  { value: 'Gender Wise', label: 'Gender Wise' },
];

const ATTENDANCE_SOURCE_OPTIONS: TealSelectOption[] = [
  { value: 'Automatic', label: 'Automatic' },
  { value: 'Manual', label: 'Manual' },
];

const OVERALL_PASS_RULES: TealSelectOption[] = [
  { value: 'Pass in Total', label: 'Pass in Total' },
  { value: 'Pass in Each Code', label: 'Pass in Each Code' },
  { value: 'Pass in Both', label: 'Pass in Both' },
];

const ROUNDING_OPTIONS: TealSelectOption[] = [
  { value: 'None', label: 'None' },
  { value: 'Round', label: 'Round' },
  { value: 'Ceil', label: 'Ceil' },
  { value: 'Floor', label: 'Floor' },
];

function buildYearOptions(masterConfig: AcademicMasterPayload): TealSelectOption[] {
  const set = new Set<string>(masterConfig.academicYears || []);
  if (masterConfig.activeYear) set.add(masterConfig.activeYear);
  if (set.size === 0) set.add(String(new Date().getFullYear()));
  return Array.from(set)
    .sort((a, b) => b.localeCompare(a))
    .map((y) => ({ value: y, label: y }));
}

function buildDeptOptions(
  masterConfig: AcademicMasterPayload,
  mappingsConfig: ClassMappingsPayload | null
): TealSelectOption[] {
  const set = new Set<string>(masterConfig.departments || []);
  (mappingsConfig?.rows || []).forEach((r) => {
    if (r.department?.trim()) set.add(r.department.trim());
  });
  if (set.size === 0) set.add('School');
  return Array.from(set).map((d) => ({ value: d, label: d }));
}

function buildClassOptions(
  masterConfig: AcademicMasterPayload,
  mappingsConfig: ClassMappingsPayload | null,
  department: string
): TealSelectOption[] {
  const mapped = (mappingsConfig?.rows || [])
    .filter((r) => r.active && (!department || r.department === department))
    .map((r) => r.className);
  const raw = Array.from(new Set(mapped.length > 0 ? mapped : masterConfig.classes || []));
  return sortClassesSequentially(raw).map((c) => ({ value: c, label: c }));
}

/* =====================================================================
   5. CLASS TEST MAPPING
   ===================================================================== */
export const SemCtMappingPage: React.FC<Omit<SemExamConfigPageProps, 'subjectsConfig'>> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  examSetup,
  onExamSetupUpdated,
}) => {
  const yearOptions = useMemo(() => buildYearOptions(masterConfig), [masterConfig]);
  const deptOptions = useMemo(
    () => buildDeptOptions(masterConfig, mappingsConfig),
    [masterConfig, mappingsConfig]
  );
  const defaultYear = masterConfig.activeYear || yearOptions[0]?.value || '';
  const defaultDept = deptOptions[0]?.value || 'School';

  const classOptions = useMemo(
    () => buildClassOptions(masterConfig, mappingsConfig, defaultDept),
    [masterConfig, mappingsConfig, defaultDept]
  );

  const semExams = useMemo(
    () =>
      (examSetup.exams || [])
        .filter((e) => e.examType !== 'Class Test')
        .sort((a, b) => (a.serial ?? 9999) - (b.serial ?? 9999)),
    [examSetup.exams]
  );
  const ctExams = useMemo(
    () => (examSetup.exams || []).filter((e) => e.examType === 'Class Test'),
    [examSetup.exams]
  );

  const [academicYear, setAcademicYear] = useState(defaultYear);
  const [department, setDepartment] = useState(defaultDept);
  const [className, setClassName] = useState(classOptions[0]?.value || '');
  const [semExamId, setSemExamId] = useState(semExams[0]?.id || '');
  const [selectedCtIds, setSelectedCtIds] = useState<string[]>([]);
  const [weightPct, setWeightPct] = useState('20');
  const [countMode, setCountMode] = useState<'average' | 'best' | 'sum'>('average');

  const [filterYear, setFilterYear] = useState(defaultYear);
  const [searchedYear, setSearchedYear] = useState<string | null>(null);
  const [searchAll, setSearchAll] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const filteredClassOptions = useMemo(
    () => buildClassOptions(masterConfig, mappingsConfig, department),
    [masterConfig, mappingsConfig, department]
  );

  const semExamOptions = useMemo<TealSelectOption[]>(
    () => semExams.map((e) => ({ value: e.id, label: stripDuplicateYearSuffix(e.title) })),
    [semExams]
  );

  const examNameMap = useMemo(
    () => new Map((examSetup.exams || []).map((e) => [e.id, stripDuplicateYearSuffix(e.title)])),
    [examSetup.exams]
  );

  const handleSave = async () => {
    if (!canEdit) return;
    if (!semExamId || !className || selectedCtIds.length === 0) {
      setFeedback({ type: 'error', text: 'Select class, semester exam, and at least one class test.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const nextItem: ClassTestMappingItem = {
        id: `ctm_${Date.now().toString(36)}`,
        semesterExamId: semExamId,
        className,
        classTestExamIds: selectedCtIds,
        weightPct: Math.max(0, Math.min(100, Number(weightPct) || 20)),
        countMode,
        active: true,
      };
      const others = (examSetup.ctMappings || []).filter(
        (m) => !(m.semesterExamId === semExamId && m.className === className)
      );
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        ctMappings: [nextItem, ...others],
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setSearchedYear(academicYear);
      setFeedback({ type: 'success', text: 'Class test mapping saved.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  const assignedList = useMemo(() => {
    if (searchedYear === null) return [];
    const q = searchAll.trim().toLowerCase();
    return (examSetup.ctMappings || []).filter((m) => {
      if (!q) return true;
      const semName = examNameMap.get(m.semesterExamId) || '';
      const ctNames = m.classTestExamIds.map((id) => examNameMap.get(id) || id).join(', ');
      return `${m.className} ${semName} ${ctNames}`.toLowerCase().includes(q);
    });
  }, [examSetup.ctMappings, searchedYear, searchAll, examNameMap]);

  const handleDeleteSelected = async () => {
    if (!canEdit || selectedIds.size === 0) return;
    setSaving(true);
    try {
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        ctMappings: (examSetup.ctMappings || []).filter((m) => !selectedIds.has(m.id)),
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setSelectedIds(new Set());
      setFeedback({ type: 'success', text: 'Selected mapping(s) deleted.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={feedback} onClose={() => setFeedback(null)} />

      <FloatingSectionCard badge="Class test mapping">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-x-[14px]">
          <div className="mb-[14px]">
            <TealSelect
              label="Academic Year"
              required
              value={academicYear}
              placeholder="Select academic year"
              options={yearOptions}
              onChange={setAcademicYear}
            />
          </div>
          <div className="mb-[14px]">
            <TealSelect
              label="Department"
              required
              value={department}
              placeholder="Select department"
              options={deptOptions}
              onChange={setDepartment}
            />
          </div>
          <div className="mb-[14px]">
            <TealSelect
              label="Class"
              required
              value={className}
              placeholder="Select class"
              options={filteredClassOptions}
              onChange={setClassName}
            />
          </div>
          <div className="mb-[14px]">
            <TealSelect
              label="Semester exam"
              required
              value={semExamId}
              placeholder="Select semester exam"
              options={semExamOptions}
              onChange={setSemExamId}
            />
          </div>
        </div>

        <div className="text-[14px] font-bold text-[#12343a] mb-2">
          Total records: {ctExams.length}
        </div>

        <div className="overflow-hidden bg-white rounded-[14px] border border-[#98d9cc]/90 mb-4">
          {ctExams.length === 0 ? (
            <TealEmptyBox title="No data found" />
          ) : (
            <div className="p-3.5 space-y-3">
              <div className="flex flex-wrap gap-2">
                {ctExams.map((ct) => {
                  const active = selectedCtIds.includes(ct.id);
                  return (
                    <button
                      key={ct.id}
                      type="button"
                      onClick={() =>
                        setSelectedCtIds((prev) =>
                          prev.includes(ct.id) ? prev.filter((x) => x !== ct.id) : [...prev, ct.id]
                        )
                      }
                      className={`px-3.5 py-2 rounded-[8px] border text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer ${
                        active
                          ? 'bg-[#075a54] border-[#075a54] text-white'
                          : 'bg-white border-[#b9ddd5] text-[#12343a] hover:bg-[#eef8f5]'
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5" />}
                      <span>{stripDuplicateYearSuffix(ct.title)}</span>
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <div className="text-[13px] text-[#12343a] mb-1">Weight (%)</div>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    min={0}
                    max={100}
                    value={weightPct}
                    onChange={(e) => setWeightPct(e.target.value)}
                    className="w-full h-[42px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px] outline-none"
                  />
                </div>
                <TealSelect
                  label="Calculation mode"
                  value={countMode}
                  placeholder="Select mode"
                  clearable={false}
                  options={[
                    { value: 'average', label: 'Average' },
                    { value: 'best', label: 'Best' },
                    { value: 'sum', label: 'Sum' },
                  ]}
                  onChange={(v) => setCountMode(v as 'average' | 'best' | 'sum')}
                />
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={!canEdit || saving}
          onClick={() => void handleSave()}
          className="w-full sm:w-auto sm:min-w-[140px] min-h-[43px] rounded-[8px] px-[20px] text-white text-[14px] font-semibold disabled:opacity-60 cursor-pointer"
          style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
        >
          {saving ? 'Saving...' : 'Save'}
        </button>
      </FloatingSectionCard>

      <FloatingSectionCard badge="Assigned list" className="mt-[22px]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 mb-3">
          <div className="text-[14px] font-bold text-[#12343a]">
            Total records: {assignedList.length}
          </div>
          <div className="flex flex-wrap items-center gap-[8px]">
            <div className="w-[125px]">
              <TealSelect
                value={filterYear}
                placeholder="Year"
                options={yearOptions}
                onChange={setFilterYear}
              />
            </div>
            <button
              type="button"
              onClick={() => setSearchedYear(filterYear)}
              className="min-h-[43px] px-4 rounded-[8px] text-white text-[13px] font-semibold cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
            >
              Search
            </button>
            <button
              type="button"
              disabled={!canEdit || selectedIds.size === 0 || saving}
              onClick={() => void handleDeleteSelected()}
              className="min-h-[43px] px-3.5 rounded-[8px] text-white text-[13px] font-semibold disabled:opacity-60 cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
            >
              Delete selected
            </button>
            <button
              type="button"
              disabled
              className="min-h-[43px] px-3.5 rounded-[8px] text-white text-[13px] font-semibold opacity-60 cursor-not-allowed"
              style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
            >
              Copy to
            </button>
            <button
              type="button"
              onClick={() => {
                setSearchAll('');
                setSearchedYear(null);
                setSelectedIds(new Set());
              }}
              className="min-h-[43px] px-3.5 rounded-[8px] text-white text-[13px] font-semibold cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
            >
              Clear
            </button>
            <input
              type="text"
              value={searchAll}
              onChange={(e) => setSearchAll(e.target.value)}
              placeholder="Search all"
              className="w-full sm:w-[190px] h-[43px] rounded-[8px] border border-[#b9ddd5] bg-white px-[12px] text-[13.5px] outline-none"
            />
          </div>
        </div>

        <div className="overflow-hidden bg-white rounded-[16px] border border-[#98d9cc]/90 shadow-sm">
          {searchedYear === null ? (
            <TealEmptyBox title="Select an academic year to search." />
          ) : assignedList.length === 0 ? (
            <TealEmptyBox title="No mappings found" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse min-w-[600px]">
                <thead>
                  <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                    <th className="w-[48px] px-3 py-[12px] border-r border-white/10" />
                    <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Class</th>
                    <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Semester exam</th>
                    <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Class tests</th>
                    <th className="px-[16px] py-[12px] text-[11.5px] font-bold uppercase text-[#f0fbf8] text-center">Weight / Mode</th>
                  </tr>
                </thead>
                <tbody>
                  {assignedList.map((m, idx) => {
                    const checked = selectedIds.has(m.id);
                    return (
                      <tr key={m.id} className={`border-b border-[#e5f3ef] ${checked ? 'bg-[#d9f3ec]' : idx % 2 === 1 ? 'bg-[#e1f5f0]/60' : 'bg-white'}`}>
                        <td className="px-3 py-[11px] border-r border-[#e5f3ef] text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(m.id)) next.delete(m.id);
                                else next.add(m.id);
                                return next;
                              })
                            }
                            className={`w-[17px] h-[17px] rounded-[4px] border-[1.5px] mx-auto flex items-center justify-center cursor-pointer ${
                              checked ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-[#b9ddd5] bg-white'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" strokeWidth={3} />}
                          </button>
                        </td>
                        <td className="px-[16px] py-[11px] border-r border-[#e5f3ef] text-[13.5px]">{m.className}</td>
                        <td className="px-[16px] py-[11px] border-r border-[#e5f3ef] text-[13.5px] font-medium">
                          {examNameMap.get(m.semesterExamId) || m.semesterExamId}
                        </td>
                        <td className="px-[16px] py-[11px] border-r border-[#e5f3ef] text-[13.5px]">
                          {m.classTestExamIds.map((id) => examNameMap.get(id) || id).join(', ')}
                        </td>
                        <td className="px-[16px] py-[11px] text-[13.5px] text-center capitalize">
                          {m.weightPct}% · {m.countMode}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </FloatingSectionCard>
    </div>
  );
};

/* =====================================================================
   6. EXAM CONFIGURE (Exam settings + Assigned list)
   ===================================================================== */
export const SemExamConfigurePage: React.FC<Omit<SemExamConfigPageProps, 'subjectsConfig'>> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  examSetup,
  onExamSetupUpdated,
}) => {
  const yearOptions = useMemo(() => buildYearOptions(masterConfig), [masterConfig]);
  const deptOptions = useMemo(
    () => buildDeptOptions(masterConfig, mappingsConfig),
    [masterConfig, mappingsConfig]
  );
  const defaultYear = masterConfig.activeYear || yearOptions[0]?.value || '';
  const defaultDept = deptOptions[0]?.value || 'School';
  const initialClasses = useMemo(
    () => buildClassOptions(masterConfig, mappingsConfig, defaultDept),
    [masterConfig, mappingsConfig, defaultDept]
  );
  const semExams = useMemo(
    () =>
      (examSetup.exams || [])
        .filter((e) => e.examType !== 'Class Test')
        .sort((a, b) => (a.serial ?? 9999) - (b.serial ?? 9999)),
    [examSetup.exams]
  );

  const [academicYear, setAcademicYear] = useState(defaultYear);
  const [department, setDepartment] = useState(defaultDept);
  const [className, setClassName] = useState(initialClasses[0]?.value || '');
  const [examId, setExamId] = useState(semExams[0]?.id || '');
  const [meritProcessType, setMeritProcessType] = useState('Total Mark (Sequential)');
  const [resultViewFormat, setResultViewFormat] = useState('Result status');
  const [meritPosition1, setMeritPosition1] = useState('Class Wise');
  const [meritPosition2, setMeritPosition2] = useState('Class Wise');
  const [attendanceCountFrom, setAttendanceCountFrom] = useState('Automatic');

  const [filterYear, setFilterYear] = useState(defaultYear);
  const [searchedYear, setSearchedYear] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const classOptions = useMemo(
    () => buildClassOptions(masterConfig, mappingsConfig, department),
    [masterConfig, mappingsConfig, department]
  );
  const examOptions = useMemo<TealSelectOption[]>(
    () => semExams.map((e) => ({ value: e.id, label: stripDuplicateYearSuffix(e.title) })),
    [semExams]
  );
  const examNameMap = useMemo(
    () => new Map(semExams.map((e) => [e.id, stripDuplicateYearSuffix(e.title)])),
    [semExams]
  );

  const handleSave = async () => {
    if (!canEdit) return;
    if (!academicYear || !department || !className || !examId) {
      setFeedback({ type: 'error', text: 'Please fill all required fields.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const id = `ses_${academicYear}_${department}_${className}_${examId}`.replace(/\s+/g, '_').toLowerCase();
      const item: SemExamSettingItem = {
        id,
        academicYear,
        department,
        className,
        examId,
        meritProcessType,
        resultViewFormat,
        meritPosition1,
        meritPosition2,
        attendanceCountFrom,
      };
      const others = (examSetup.semExamSettings || []).filter((x) => x.id !== id);
      const prevCfg = examSetup.examConfigs?.[examId];
      const nextCfg: ExamGeneralConfigRule = {
        examId,
        passMode: prevCfg?.passMode || 'total',
        roundingMode: prevCfg?.roundingMode || 'round',
        fourthSubjectBonus: prevCfg?.fourthSubjectBonus ?? true,
        fourthSubjectMinGpa: prevCfg?.fourthSubjectMinGpa ?? 2.0,
        includeAttendanceMark: attendanceCountFrom === 'Automatic',
        includeCocurricular: prevCfg?.includeCocurricular ?? false,
        published: prevCfg?.published ?? false,
      };
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        semExamSettings: [item, ...others],
        examConfigs: { ...(examSetup.examConfigs || {}), [examId]: nextCfg },
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setSearchedYear(academicYear);
      setFilterYear(academicYear);
      setFeedback({ type: 'success', text: 'Exam settings saved successfully.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  const assignedList = useMemo(() => {
    if (searchedYear === null) return [];
    const q = search.trim().toLowerCase();
    return (examSetup.semExamSettings || [])
      .filter((s) => {
        if (searchedYear && s.academicYear !== searchedYear) return false;
        if (!q) return true;
        return `${s.academicYear} ${s.className} ${examNameMap.get(s.examId) || ''} ${s.meritProcessType}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => getClassSortRank(a.className) - getClassSortRank(b.className));
  }, [examSetup.semExamSettings, searchedYear, search, examNameMap]);

  const handleDeleteSelected = async () => {
    if (!canEdit || selectedIds.size === 0) return;
    setSaving(true);
    try {
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        semExamSettings: (examSetup.semExamSettings || []).filter((s) => !selectedIds.has(s.id)),
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setSelectedIds(new Set());
      setFeedback({ type: 'success', text: 'Selected setting(s) deleted.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={feedback} onClose={() => setFeedback(null)} />

      <FloatingSectionCard badge="Exam settings">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px]">
          <div className="mb-[14px]">
            <TealSelect label="Academic Year" required value={academicYear} placeholder="Select academic year" options={yearOptions} onChange={setAcademicYear} />
          </div>
          <div className="mb-[14px]">
            <TealSelect label="Department" required value={department} placeholder="Select department" options={deptOptions} onChange={setDepartment} />
          </div>
          <div className="mb-[14px]">
            <TealSelect label="Class" required value={className} placeholder="Select class" options={classOptions} onChange={setClassName} />
          </div>
          <div className="mb-[14px]">
            <TealSelect label="Exam" required value={examId} placeholder="Select exam" options={examOptions} onChange={setExamId} />
          </div>
          <div className="mb-[14px]">
            <TealSelect label="Merit process type" required clearable={false} value={meritProcessType} placeholder="Select" options={MERIT_PROCESS_OPTIONS} onChange={setMeritProcessType} />
          </div>
          <div className="mb-[14px]">
            <TealSelect label="Result view format" required clearable={false} value={resultViewFormat} placeholder="Select" options={RESULT_VIEW_OPTIONS} onChange={setResultViewFormat} />
          </div>
          <div className="mb-[14px]">
            <TealSelect label="Merit position 1 (mark sheet)" required clearable={false} value={meritPosition1} placeholder="Select" options={MERIT_POSITION_OPTIONS} onChange={setMeritPosition1} />
          </div>
          <div className="mb-[14px]">
            <TealSelect label="Merit position 2 (mark sheet)" required clearable={false} value={meritPosition2} placeholder="Select" options={MERIT_POSITION_OPTIONS} onChange={setMeritPosition2} />
          </div>
          <div className="mb-[14px]">
            <TealSelect label="Attendance count from (mark sheet)" required clearable={false} value={attendanceCountFrom} placeholder="Select" options={ATTENDANCE_SOURCE_OPTIONS} onChange={setAttendanceCountFrom} />
          </div>
        </div>

        <button
          type="button"
          disabled={!canEdit || saving}
          onClick={() => void handleSave()}
          className="w-full sm:w-auto sm:min-w-[140px] min-h-[43px] rounded-[8px] px-[20px] text-white text-[14px] font-semibold disabled:opacity-60 cursor-pointer"
          style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
        >
          {saving ? 'Saving...' : 'Save'}
        </button>
      </FloatingSectionCard>

      <FloatingSectionCard badge="Assigned list" className="mt-[22px]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 mb-3">
          <div className="text-[14px] font-bold text-[#12343a]">
            Total records: {assignedList.length}
          </div>
          <div className="flex flex-wrap items-center gap-[8px]">
            <div className="w-[125px]">
              <TealSelect value={filterYear} placeholder="Year" options={yearOptions} onChange={setFilterYear} />
            </div>
            <button
              type="button"
              onClick={() => setSearchedYear(filterYear)}
              className="min-h-[43px] px-4 rounded-[8px] text-white text-[13px] font-semibold cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
            >
              Search
            </button>
            <button
              type="button"
              disabled={!canEdit || selectedIds.size === 0 || saving}
              onClick={() => void handleDeleteSelected()}
              className="min-h-[43px] px-3.5 rounded-[8px] text-white text-[13px] font-semibold disabled:opacity-60 cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
            >
              Delete selected
            </button>
            <button
              type="button"
              disabled
              className="min-h-[43px] px-3.5 rounded-[8px] text-white text-[13px] font-semibold opacity-60 cursor-not-allowed"
              style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
            >
              Copy to
            </button>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setSearchedYear(null);
                setSelectedIds(new Set());
              }}
              className="min-h-[43px] px-3.5 rounded-[8px] text-white text-[13px] font-semibold cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
            >
              Clear
            </button>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search"
              className="w-full sm:w-[190px] h-[43px] rounded-[8px] border border-[#b9ddd5] bg-white px-[12px] text-[13.5px] outline-none"
            />
          </div>
        </div>

        <div className="overflow-hidden bg-white rounded-[16px] border border-[#98d9cc]/90 shadow-sm">
          {searchedYear === null ? (
            <TealEmptyBox title="Select an academic year to search." />
          ) : assignedList.length === 0 ? (
            <TealEmptyBox title="No exam settings found" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse min-w-[780px]">
                <thead>
                  <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                    <th className="w-[48px] px-3 py-[12px] border-r border-white/10" />
                    <th className="px-4 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Year / Class</th>
                    <th className="px-4 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Exam</th>
                    <th className="px-4 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Merit Process</th>
                    <th className="px-4 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Positions</th>
                    <th className="px-4 py-[12px] text-[11.5px] font-bold uppercase text-[#f0fbf8] text-center">Attendance</th>
                  </tr>
                </thead>
                <tbody>
                  {assignedList.map((s, idx) => {
                    const checked = selectedIds.has(s.id);
                    return (
                      <tr key={s.id} className={`border-b border-[#e5f3ef] ${checked ? 'bg-[#d9f3ec]' : idx % 2 === 1 ? 'bg-[#e1f5f0]/60' : 'bg-white'}`}>
                        <td className="px-3 py-[11px] border-r border-[#e5f3ef] text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(s.id)) next.delete(s.id);
                                else next.add(s.id);
                                return next;
                              })
                            }
                            className={`w-[17px] h-[17px] rounded-[4px] border-[1.5px] mx-auto flex items-center justify-center cursor-pointer ${
                              checked ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-[#b9ddd5] bg-white'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" strokeWidth={3} />}
                          </button>
                        </td>
                        <td className="px-4 py-[11px] border-r border-[#e5f3ef] text-[13.5px]">{s.academicYear} · {s.className}</td>
                        <td className="px-4 py-[11px] border-r border-[#e5f3ef] text-[13.5px] font-medium">{examNameMap.get(s.examId) || s.examId}</td>
                        <td className="px-4 py-[11px] border-r border-[#e5f3ef] text-[13px]">{s.meritProcessType}</td>
                        <td className="px-4 py-[11px] border-r border-[#e5f3ef] text-[13px]">{s.meritPosition1} / {s.meritPosition2}</td>
                        <td className="px-4 py-[11px] text-[13px] text-center">{s.attendanceCountFrom}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </FloatingSectionCard>
    </div>
  );
};

/* =====================================================================
   7. MARK CONFIGURE (2 tabs: Exam mark settings | Update mark settings)
   ===================================================================== */
export const SemMarkConfigurePage: React.FC<SemExamConfigPageProps> = ({
  institute,
  currentUid,
  canEdit,
  masterConfig,
  mappingsConfig,
  subjectsConfig,
  examSetup,
  onExamSetupUpdated,
}) => {
  const yearOptions = useMemo(() => buildYearOptions(masterConfig), [masterConfig]);
  const deptOptions = useMemo(
    () => buildDeptOptions(masterConfig, mappingsConfig),
    [masterConfig, mappingsConfig]
  );
  const defaultYear = masterConfig.activeYear || yearOptions[0]?.value || '';
  const defaultDept = deptOptions[0]?.value || 'School';
  const initialClasses = useMemo(
    () => buildClassOptions(masterConfig, mappingsConfig, defaultDept),
    [masterConfig, mappingsConfig, defaultDept]
  );
  const semExams = useMemo(
    () =>
      (examSetup.exams || [])
        .filter((e) => e.examType !== 'Class Test')
        .sort((a, b) => (a.serial ?? 9999) - (b.serial ?? 9999)),
    [examSetup.exams]
  );

  const [tab, setTab] = useState<'create' | 'update'>('create');
  const [academicYear, setAcademicYear] = useState(defaultYear);
  const [department, setDepartment] = useState(defaultDept);
  const [className, setClassName] = useState(initialClasses[0]?.value || '');
  const [examId, setExamId] = useState(semExams[0]?.id || '');
  const [hasSearched, setHasSearched] = useState(false);

  // Create tab state
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [selectedCodeIds, setSelectedCodeIds] = useState<string[]>([]);
  const [overallPassRule, setOverallPassRule] = useState('');
  const [overallPassMarkPct, setOverallPassMarkPct] = useState('');
  const [roundingMethod, setRoundingMethod] = useState('');

  // Update tab state
  const [updYear, setUpdYear] = useState(defaultYear);
  const [updDept, setUpdDept] = useState(defaultDept);
  const [updClass, setUpdClass] = useState(initialClasses[0]?.value || '');
  const [updExamId, setUpdExamId] = useState(semExams[0]?.id || '');
  const [updSearched, setUpdSearched] = useState(true);
  const [updKeyword, setUpdKeyword] = useState('');
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(() => new Set());
  const [rowsPerPage, setRowsPerPage] = useState(15);
  const [currentPage, setCurrentPage] = useState(1);

  // Modals & export state
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [editingRowIds, setEditingRowIds] = useState<string[]>([]);
  const [editWrMax, setEditWrMax] = useState('');
  const [editWrPass, setEditWrPass] = useState('');
  const [editMcqMax, setEditMcqMax] = useState('');
  const [editMcqPass, setEditMcqPass] = useState('');
  const [editPrMax, setEditPrMax] = useState('');
  const [editPrPass, setEditPrPass] = useState('');

  const [showAddModal, setShowAddModal] = useState(false);
  const [addMode, setAddMode] = useState<'existing' | 'custom'>('existing');
  const [addSubjectId, setAddSubjectId] = useState('');
  const [addCustomName, setAddCustomName] = useState('');
  const [addCustomCode, setAddCustomCode] = useState('');
  const [addWrMax, setAddWrMax] = useState('70');
  const [addWrPass, setAddWrPass] = useState('0');
  const [addMcqMax, setAddMcqMax] = useState('30');
  const [addMcqPass, setAddMcqPass] = useState('0');
  const [addPrMax, setAddPrMax] = useState('0');
  const [addPrPass, setAddPrPass] = useState('0');

  const [showCopyModal, setShowCopyModal] = useState(false);
  const [copyTargetClass, setCopyTargetClass] = useState('');
  const [copyTargetExamId, setCopyTargetExamId] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const classOptions = useMemo(
    () => buildClassOptions(masterConfig, mappingsConfig, department),
    [masterConfig, mappingsConfig, department]
  );
  const updClassOptions = useMemo(
    () => buildClassOptions(masterConfig, mappingsConfig, updDept),
    [masterConfig, mappingsConfig, updDept]
  );
  const examOptions = useMemo<TealSelectOption[]>(
    () => semExams.map((e) => ({ value: e.id, label: stripDuplicateYearSuffix(e.title) })),
    [semExams]
  );
  const examNameMap = useMemo(
    () => new Map(semExams.map((e) => [e.id, stripDuplicateYearSuffix(e.title)])),
    [semExams]
  );

  const availableSubjects = useMemo(() => {
    if (!hasSearched) return [];
    const active = (subjectsConfig.items || []).filter((s) => s.active);
    const deptSubs = active.filter((s) => s.department === department);
    return deptSubs.length > 0 ? deptSubs : active;
  }, [hasSearched, subjectsConfig.items, department]);

  const availableCodes = useMemo(() => {
    if (!hasSearched) return [];
    return (examSetup.examCodes || []).filter(
      (c) =>
        (!c.academicYear || c.academicYear === academicYear) &&
        (!c.className || c.className === className)
    );
  }, [hasSearched, examSetup.examCodes, academicYear, className]);

  // Build rows for Update mark settings tab (combining saved markConfigs + active subjects fallback)
  interface MarkDisplayRow {
    rowId: string;
    subjectId: string;
    subjectCode: string;
    subjectName: string;
    writtenMax: number;
    writtenPass: number;
    mcqMax: number;
    mcqPass: number;
    practicalMax: number;
    practicalPass: number;
    lines: string[];
    fromSavedConfig: boolean;
  }

  const matchingUpdSetting = useMemo(() => {
    return (examSetup.semMarkSettings || []).find(
      (s) =>
        (!updYear || s.academicYear === updYear) &&
        (!updDept || s.department === updDept) &&
        (!updClass || s.className === updClass) &&
        (!updExamId || s.examId === updExamId)
    );
  }, [examSetup.semMarkSettings, updYear, updDept, updClass, updExamId]);

  const effectiveExamKey = updExamId || 'default';
  const effectiveClassKey = updClass || 'All';

  const makeMarkConfigId = (examKey: string, clsKey: string, subjectId: string) =>
    `mc_${examKey}_${clsKey}_${subjectId}`.replace(/\s+/g, '_').toLowerCase();

  const buildMarkLines = (
    wrMax: number,
    wrPass: number,
    mcqMax: number,
    mcqPass: number,
    prMax: number,
    prPass: number
  ) => {
    const fmt = (n: number) => n.toFixed(2);
    const lines: string[] = [];
    if (mcqMax > 0) lines.push(`MCQ: total ${fmt(mcqMax)}, conversion 100.00%, pass ${fmt(mcqPass)}`);
    if (prMax > 0) lines.push(`PR: total ${fmt(prMax)}, conversion 100.00%, pass ${fmt(prPass)}`);
    if (wrMax > 0) lines.push(`WR: total ${fmt(wrMax)}, conversion 100.00%, pass ${fmt(wrPass)}`);
    if (lines.length === 0) lines.push(`WR: total ${fmt(0)}, conversion 100.00%, pass ${fmt(0)}`);
    return lines;
  };

  const allActiveSubjectOptions = useMemo<TealSelectOption[]>(() => {
    const activeSubs = (subjectsConfig.items || []).filter((s) => s.active);
    const deptSubs = updDept ? activeSubs.filter((s) => s.department === updDept) : activeSubs;
    const otherSubs = updDept ? activeSubs.filter((s) => s.department !== updDept) : [];
    return [...deptSubs, ...otherSubs].map((s) => ({
      value: s.id,
      label: s.code ? `${s.name} (${s.code})` : s.name,
    }));
  }, [subjectsConfig.items, updDept]);

  const allMarkRows = useMemo<MarkDisplayRow[]>(() => {
    if (!updSearched) return [];
    const savedConfigs = (examSetup.markConfigs || []).filter(
      (mc) => mc.examId === effectiveExamKey && mc.className === effectiveClassKey
    );

    if (savedConfigs.length > 0) {
      return savedConfigs.map((mc) => ({
        rowId: mc.id,
        subjectId: mc.subjectId,
        subjectCode: mc.subjectCode,
        subjectName: mc.subjectName,
        writtenMax: mc.writtenMax,
        writtenPass: mc.writtenPass,
        mcqMax: mc.mcqMax,
        mcqPass: mc.mcqPass,
        practicalMax: mc.practicalMax,
        practicalPass: mc.practicalPass,
        lines: buildMarkLines(
          mc.writtenMax,
          mc.writtenPass,
          mc.mcqMax,
          mc.mcqPass,
          mc.practicalMax,
          mc.practicalPass
        ),
        fromSavedConfig: true,
      }));
    }

    // If a SemMarkSettingItem explicitly exists (including after deleting all rows),
    // respect its subjectIds literally — never re-populate deleted subjects.
    const activeSubs = (subjectsConfig.items || []).filter((s) => s.active);
    const deptSubs = updDept ? activeSubs.filter((s) => s.department === updDept) : activeSubs;
    const pool = deptSubs.length > 0 ? deptSubs : activeSubs;

    const targetPool = matchingUpdSetting
      ? activeSubs.filter((s) => matchingUpdSetting.subjectIds.includes(s.id))
      : pool;

    return targetPool.map((s) => {
      const full = Number(s.fullMarks) || 100;
      const nm = s.name.toLowerCase();
      let wrMax = full;
      let mcqMax = 0;
      let prMax = 0;
      if (s.subjectType === 'Practical' || nm.includes('ict')) {
        mcqMax = full <= 50 ? 25 : 30;
        prMax = full - mcqMax;
        wrMax = 0;
      } else if (nm.includes('agriculture') || nm.includes('agri')) {
        prMax = Math.round(full * 0.25);
        wrMax = full - prMax;
      } else if (full === 100 && !nm.includes('english')) {
        mcqMax = 30;
        wrMax = 70;
      }
      return {
        rowId: makeMarkConfigId(effectiveExamKey, effectiveClassKey, s.id),
        subjectId: s.id,
        subjectCode: s.code,
        subjectName: s.name,
        writtenMax: wrMax,
        writtenPass: 0,
        mcqMax,
        mcqPass: 0,
        practicalMax: prMax,
        practicalPass: 0,
        lines: buildMarkLines(wrMax, 0, mcqMax, 0, prMax, 0),
        fromSavedConfig: false,
      };
    });
  }, [
    updSearched,
    examSetup.markConfigs,
    matchingUpdSetting,
    subjectsConfig.items,
    updDept,
    effectiveExamKey,
    effectiveClassKey,
  ]);

  const filteredMarkRows = useMemo(() => {
    const q = updKeyword.trim().toLowerCase();
    if (!q) return allMarkRows;
    return allMarkRows.filter((r) =>
      `${r.subjectName} ${r.subjectCode} ${r.lines.join(' ')}`.toLowerCase().includes(q)
    );
  }, [allMarkRows, updKeyword]);

  const totalPages = Math.max(1, Math.ceil(filteredMarkRows.length / rowsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const pagedRows = useMemo(
    () => filteredMarkRows.slice((safePage - 1) * rowsPerPage, safePage * rowsPerPage),
    [filteredMarkRows, safePage, rowsPerPage]
  );

  const allPageSelected =
    pagedRows.length > 0 && pagedRows.every((r) => selectedRowIds.has(r.rowId));

  const toggleSelectAllPage = () => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) pagedRows.forEach((r) => next.delete(r.rowId));
      else pagedRows.forEach((r) => next.add(r.rowId));
      return next;
    });
  };

  const toggleSelectRow = (id: string) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSave = async () => {
    if (!canEdit) return;
    if (!overallPassRule || !overallPassMarkPct.trim() || !roundingMethod) {
      setFeedback({ type: 'error', text: 'Please fill Overall pass rules, Overall pass mark (%), and Rounding method.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const id = `sms_${academicYear}_${department}_${className}_${examId}`.replace(/\s+/g, '_').toLowerCase();
      const item: SemMarkSettingItem = {
        id,
        academicYear,
        department,
        className,
        examId,
        subjectIds: selectedSubjectIds,
        examCodeIds: selectedCodeIds,
        overallPassRule,
        overallPassMarkPct: overallPassMarkPct.trim(),
        roundingMethod,
      };
      const others = (examSetup.semMarkSettings || []).filter((m) => m.id !== id);
      // Sync selected subjects into markConfigs for this exam/class while preserving existing mark splits
      const targetExamKey = examId || 'default';
      const targetClassKey = className || 'All';
      const otherMarkConfigs = (examSetup.markConfigs || []).filter(
        (mc) => !(mc.examId === targetExamKey && mc.className === targetClassKey)
      );
      const existingForTarget = new Map(
        (examSetup.markConfigs || [])
          .filter((mc) => mc.examId === targetExamKey && mc.className === targetClassKey)
          .map((mc) => [mc.subjectId, mc])
      );
      const syncedMarkConfigs: ExamMarkConfigItem[] = selectedSubjectIds.map((sid) => {
        const prev = existingForTarget.get(sid);
        if (prev) return prev;
        const sub = (subjectsConfig.items || []).find((s) => s.id === sid);
        const full = Number(sub?.fullMarks) || 100;
        const nm = (sub?.name || '').toLowerCase();
        let wrMax = full;
        let mcqMax = 0;
        let prMax = 0;
        if (sub?.subjectType === 'Practical' || nm.includes('ict')) {
          mcqMax = full <= 50 ? 25 : 30;
          prMax = full - mcqMax;
          wrMax = 0;
        } else if (nm.includes('agriculture') || nm.includes('agri')) {
          prMax = Math.round(full * 0.25);
          wrMax = full - prMax;
        } else if (full === 100 && !nm.includes('english')) {
          mcqMax = 30;
          wrMax = 70;
        }
        return {
          id: makeMarkConfigId(targetExamKey, targetClassKey, sid),
          examId: targetExamKey,
          className: targetClassKey,
          subjectId: sid,
          subjectCode: sub?.code || '',
          subjectName: sub?.name || sid,
          writtenMax: wrMax,
          writtenPass: 0,
          mcqMax,
          mcqPass: 0,
          practicalMax: prMax,
          practicalPass: 0,
          ctMax: 0,
          fullMarks: wrMax + mcqMax + prMax,
          passMarks: 0,
          passMode: 'total',
        };
      });

      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        semMarkSettings: [item, ...others],
        markConfigs:
          selectedSubjectIds.length > 0
            ? [...otherMarkConfigs, ...syncedMarkConfigs]
            : examSetup.markConfigs,
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setFeedback({ type: 'success', text: 'Exam mark settings saved successfully.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  // Helper: convert a MarkDisplayRow into a real ExamMarkConfigItem
  const rowToMarkConfig = (row: MarkDisplayRow): ExamMarkConfigItem => ({
    id: row.fromSavedConfig ? row.rowId : makeMarkConfigId(effectiveExamKey, effectiveClassKey, row.subjectId),
    examId: effectiveExamKey,
    className: effectiveClassKey,
    subjectId: row.subjectId,
    subjectCode: row.subjectCode,
    subjectName: row.subjectName,
    writtenMax: row.writtenMax,
    writtenPass: row.writtenPass,
    mcqMax: row.mcqMax,
    mcqPass: row.mcqPass,
    practicalMax: row.practicalMax,
    practicalPass: row.practicalPass,
    ctMax: 0,
    fullMarks: row.writtenMax + row.mcqMax + row.practicalMax,
    passMarks: row.writtenPass + row.mcqPass + row.practicalPass,
    passMode: 'total',
  });

  // Helper: ensure SemMarkSettingItem exists with exact subjectIds so deletions persist even when 0 rows remain
  const upsertSettingSubjectIds = (
    currentSettings: SemMarkSettingItem[],
    nextSubjectIds: string[]
  ): SemMarkSettingItem[] => {
    const settingId =
      matchingUpdSetting?.id ||
      `sms_${updYear}_${updDept}_${effectiveClassKey}_${effectiveExamKey}`
        .replace(/\s+/g, '_')
        .toLowerCase();
    const updatedItem: SemMarkSettingItem = matchingUpdSetting
      ? { ...matchingUpdSetting, subjectIds: nextSubjectIds }
      : {
          id: settingId,
          academicYear: updYear,
          department: updDept,
          className: effectiveClassKey,
          examId: effectiveExamKey,
          subjectIds: nextSubjectIds,
          examCodeIds: [],
          overallPassRule: 'All subjects pass',
          overallPassMarkPct: '33',
          roundingMethod: 'Standard',
        };
    const exists = currentSettings.some((s) => s.id === settingId);
    if (exists) return currentSettings.map((s) => (s.id === settingId ? updatedItem : s));
    return [updatedItem, ...currentSettings];
  };

  const deleteRowsByIds = async (rowIdSet: Set<string>) => {
    if (!canEdit || rowIdSet.size === 0) return;
    setSaving(true);
    setFeedback(null);
    try {
      const remainingRows = allMarkRows.filter((r) => !rowIdSet.has(r.rowId));
      const deletedSubjectIds = new Set(
        allMarkRows.filter((r) => rowIdSet.has(r.rowId)).map((r) => r.subjectId)
      );

      // Keep markConfigs for all OTHER exam/class pairs untouched, and replace current pair with remainingRows
      const otherMarkConfigs = (examSetup.markConfigs || []).filter(
        (mc) => !(mc.examId === effectiveExamKey && mc.className === effectiveClassKey)
      );
      const nextMarkConfigs = [...otherMarkConfigs, ...remainingRows.map(rowToMarkConfig)];

      const nextSubjectIds = remainingRows.map((r) => r.subjectId);
      const nextSemMarkSettings = upsertSettingSubjectIds(
        (examSetup.semMarkSettings || []).map((s) =>
          s.id === matchingUpdSetting?.id
            ? { ...s, subjectIds: s.subjectIds.filter((sid) => !deletedSubjectIds.has(sid)) }
            : s
        ),
        nextSubjectIds
      );

      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        markConfigs: nextMarkConfigs,
        semMarkSettings: nextSemMarkSettings,
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setSelectedRowIds((prev) => {
        const next = new Set(prev);
        rowIdSet.forEach((id) => next.delete(id));
        return next;
      });
      setFeedback({ type: 'success', text: `${rowIdSet.size} subject mark setting(s) deleted.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSelectedRows = async () => {
    await deleteRowsByIds(selectedRowIds);
  };

  const openBulkUpdateModal = () => {
    const ids = Array.from(selectedRowIds);
    if (ids.length === 0) return;
    const first = allMarkRows.find((r) => r.rowId === ids[0]);
    setEditingRowIds(ids);
    setEditWrMax(first ? String(first.writtenMax) : '');
    setEditWrPass(first ? String(first.writtenPass) : '');
    setEditMcqMax(first ? String(first.mcqMax) : '');
    setEditMcqPass(first ? String(first.mcqPass) : '');
    setEditPrMax(first ? String(first.practicalMax) : '');
    setEditPrPass(first ? String(first.practicalPass) : '');
    setShowUpdateModal(true);
  };

  const openSingleEditModal = (row: MarkDisplayRow) => {
    setEditingRowIds([row.rowId]);
    setEditWrMax(String(row.writtenMax));
    setEditWrPass(String(row.writtenPass));
    setEditMcqMax(String(row.mcqMax));
    setEditMcqPass(String(row.mcqPass));
    setEditPrMax(String(row.practicalMax));
    setEditPrPass(String(row.practicalPass));
    setShowUpdateModal(true);
  };

  const handleBulkUpdateMarks = async () => {
    if (!canEdit || editingRowIds.length === 0) return;
    setSaving(true);
    setFeedback(null);
    try {
      const targetSet = new Set(editingRowIds);
      const otherMarkConfigs = (examSetup.markConfigs || []).filter(
        (mc) => !(mc.examId === effectiveExamKey && mc.className === effectiveClassKey)
      );
      // Materialize all currently displayed rows so nothing disappears when updating fallback rows
      const currentRowsAsConfigs = allMarkRows.map((row) => {
        if (!targetSet.has(row.rowId)) return rowToMarkConfig(row);
        const wrMax = editWrMax.trim() !== '' ? Number(editWrMax) || 0 : row.writtenMax;
        const wrPass = editWrPass.trim() !== '' ? Number(editWrPass) || 0 : row.writtenPass;
        const mcqMax = editMcqMax.trim() !== '' ? Number(editMcqMax) || 0 : row.mcqMax;
        const mcqPass = editMcqPass.trim() !== '' ? Number(editMcqPass) || 0 : row.mcqPass;
        const prMax = editPrMax.trim() !== '' ? Number(editPrMax) || 0 : row.practicalMax;
        const prPass = editPrPass.trim() !== '' ? Number(editPrPass) || 0 : row.practicalPass;
        return {
          ...rowToMarkConfig(row),
          writtenMax: wrMax,
          writtenPass: wrPass,
          mcqMax,
          mcqPass,
          practicalMax: prMax,
          practicalPass: prPass,
          fullMarks: wrMax + mcqMax + prMax,
          passMarks: wrPass + mcqPass + prPass,
        };
      });

      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        markConfigs: [...otherMarkConfigs, ...currentRowsAsConfigs],
        semMarkSettings: upsertSettingSubjectIds(
          examSetup.semMarkSettings || [],
          currentRowsAsConfigs.map((c) => c.subjectId)
        ),
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setShowUpdateModal(false);
      setEditingRowIds([]);
      setSelectedRowIds(new Set());
      setFeedback({ type: 'success', text: `Updated ${targetSet.size} subject mark setting(s).` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setSaving(false);
    }
  };

  const openAddSubjectModal = () => {
    setAddMode(allActiveSubjectOptions.length > 0 ? 'existing' : 'custom');
    setAddSubjectId(allActiveSubjectOptions[0]?.value || '');
    setAddCustomName('');
    setAddCustomCode('');
    setAddWrMax('70');
    setAddWrPass('0');
    setAddMcqMax('30');
    setAddMcqPass('0');
    setAddPrMax('0');
    setAddPrPass('0');
    setShowAddModal(true);
  };

  const handleAddSubjectMark = async () => {
    if (!canEdit) return;
    let subjectId = '';
    let subjectName = '';
    let subjectCode = '';

    if (addMode === 'existing') {
      const picked = (subjectsConfig.items || []).find((s) => s.id === addSubjectId);
      if (!picked) {
        setFeedback({ type: 'error', text: 'Please select a subject.' });
        return;
      }
      subjectId = picked.id;
      subjectName = picked.name;
      subjectCode = picked.code || '';
    } else {
      const cleanName = addCustomName.trim();
      if (!cleanName) {
        setFeedback({ type: 'error', text: 'Please enter a subject name.' });
        return;
      }
      subjectCode = addCustomCode.trim().toUpperCase();
      subjectId = `custom_${cleanName.toLowerCase().replace(/[^a-z0-9\u0980-\u09ff]+/g, '_')}_${Date.now().toString(36)}`;
      subjectName = cleanName;
    }

    const wrMax = Number(addWrMax) || 0;
    const wrPass = Number(addWrPass) || 0;
    const mcqMax = Number(addMcqMax) || 0;
    const mcqPass = Number(addMcqPass) || 0;
    const prMax = Number(addPrMax) || 0;
    const prPass = Number(addPrPass) || 0;

    if (wrMax + mcqMax + prMax <= 0) {
      setFeedback({ type: 'error', text: 'Enter at least one mark total (WR, MCQ, or PR).' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const otherMarkConfigs = (examSetup.markConfigs || []).filter(
        (mc) => !(mc.examId === effectiveExamKey && mc.className === effectiveClassKey)
      );
      const currentConfigs = allMarkRows.map(rowToMarkConfig);
      const newId = makeMarkConfigId(effectiveExamKey, effectiveClassKey, subjectId);
      const newItem: ExamMarkConfigItem = {
        id: newId,
        examId: effectiveExamKey,
        className: effectiveClassKey,
        subjectId,
        subjectCode,
        subjectName,
        writtenMax: wrMax,
        writtenPass: wrPass,
        mcqMax,
        mcqPass,
        practicalMax: prMax,
        practicalPass: prPass,
        ctMax: 0,
        fullMarks: wrMax + mcqMax + prMax,
        passMarks: wrPass + mcqPass + prPass,
        passMode: 'total',
      };

      const existingIdx = currentConfigs.findIndex(
        (c) => c.id === newId || c.subjectId === subjectId
      );
      if (existingIdx >= 0) currentConfigs[existingIdx] = newItem;
      else currentConfigs.push(newItem);

      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        markConfigs: [...otherMarkConfigs, ...currentConfigs],
        semMarkSettings: upsertSettingSubjectIds(
          examSetup.semMarkSettings || [],
          currentConfigs.map((c) => c.subjectId)
        ),
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setUpdSearched(true);
      setUpdKeyword('');
      setShowAddModal(false);
      setFeedback({ type: 'success', text: `"${subjectName}" saved successfully.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to add subject.' });
    } finally {
      setSaving(false);
    }
  };

  const handleCopyMarks = async () => {
    if (!canEdit || selectedRowIds.size === 0) return;
    if (!copyTargetClass || !copyTargetExamId) {
      setFeedback({ type: 'error', text: 'Please select target class and semester exam.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const nextConfigs: ExamMarkConfigItem[] = [...(examSetup.markConfigs || [])];
      const targets = allMarkRows.filter((r) => selectedRowIds.has(r.rowId));
      targets.forEach((row) => {
        const itemId = `mc_${copyTargetExamId}_${copyTargetClass}_${row.subjectId}`
          .replace(/\s+/g, '_')
          .toLowerCase();
        const cloned: ExamMarkConfigItem = {
          id: itemId,
          examId: copyTargetExamId,
          className: copyTargetClass,
          subjectId: row.subjectId,
          subjectCode: row.subjectCode,
          subjectName: row.subjectName,
          writtenMax: row.writtenMax,
          writtenPass: row.writtenPass,
          mcqMax: row.mcqMax,
          mcqPass: row.mcqPass,
          practicalMax: row.practicalMax,
          practicalPass: row.practicalPass,
          ctMax: 0,
          fullMarks: row.writtenMax + row.mcqMax + row.practicalMax,
          passMarks: row.writtenPass + row.mcqPass + row.practicalPass,
          passMode: 'total',
        };
        const idx = nextConfigs.findIndex((c) => c.id === itemId);
        if (idx >= 0) nextConfigs[idx] = cloned;
        else nextConfigs.push(cloned);
      });
      const targetSettingId = `sms_${updYear}_${updDept}_${copyTargetClass}_${copyTargetExamId}`
        .replace(/\s+/g, '_')
        .toLowerCase();
      const targetSubjectIds = Array.from(
        new Set([
          ...nextConfigs
            .filter((c) => c.examId === copyTargetExamId && c.className === copyTargetClass)
            .map((c) => c.subjectId),
        ])
      );
      const prevSettings = examSetup.semMarkSettings || [];
      const existingTargetSetting = prevSettings.find((s) => s.id === targetSettingId);
      const updatedTargetSetting: SemMarkSettingItem = existingTargetSetting
        ? { ...existingTargetSetting, subjectIds: targetSubjectIds }
        : {
            id: targetSettingId,
            academicYear: updYear,
            department: updDept,
            className: copyTargetClass,
            examId: copyTargetExamId,
            subjectIds: targetSubjectIds,
            examCodeIds: [],
            overallPassRule: 'All subjects pass',
            overallPassMarkPct: '33',
            roundingMethod: 'Standard',
          };
      const nextSettings = existingTargetSetting
        ? prevSettings.map((s) => (s.id === targetSettingId ? updatedTargetSetting : s))
        : [updatedTargetSetting, ...prevSettings];

      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        markConfigs: nextConfigs,
        semMarkSettings: nextSettings,
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setShowCopyModal(false);
      setCopyTargetClass('');
      setCopyTargetExamId('');
      setSelectedRowIds(new Set());
      setFeedback({
        type: 'success',
        text: `Copied ${targets.length} subject mark setting(s) to ${copyTargetClass}.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Copy failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (filteredMarkRows.length === 0) {
      setFeedback({ type: 'error', text: 'No mark settings available to export.' });
      return;
    }
    setExportingPdf(true);
    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import('html2canvas-pro'),
        import('jspdf'),
      ]);
      const wrapper = document.createElement('div');
      wrapper.style.position = 'fixed';
      wrapper.style.left = '-99999px';
      wrapper.style.top = '0';
      wrapper.style.width = '794px';
      wrapper.style.padding = '28px';
      wrapper.style.background = '#ffffff';
      wrapper.style.fontFamily = "'Hind Siliguri', 'Noto Sans Bengali', Arial, sans-serif";
      wrapper.style.color = '#12343a';

      const escapeHtml = (s: string) =>
        s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

      const examTitle = examNameMap.get(updExamId) || 'Semester Exam';
      const rowsHtml = filteredMarkRows
        .map(
          (r, i) => `
          <tr style="background:${i % 2 === 1 ? '#eef8f5' : '#ffffff'};">
            <td style="border:1px solid #b9ddd5;padding:8px 10px;font-weight:600;vertical-align:top;width:30%;">${escapeHtml(r.subjectName)}</td>
            <td style="border:1px solid #b9ddd5;padding:8px 10px;font-size:12px;line-height:1.5;">
              ${r.lines.map((l) => `<div>${escapeHtml(l)}</div>`).join('')}
            </td>
          </tr>`
        )
        .join('');

      wrapper.innerHTML = `
        <div style="text-align:center;margin-bottom:14px;">
          <div style="font-size:20px;font-weight:700;color:#075a54;">${escapeHtml(institute.name)}</div>
          <div style="font-size:13px;font-weight:600;margin-top:2px;">Exam Mark Settings Report</div>
          <div style="font-size:12px;color:#475569;margin-top:2px;">
            Year: ${escapeHtml(updYear || '—')} | Dept: ${escapeHtml(updDept || '—')} | Class: ${escapeHtml(updClass || '—')} | Exam: ${escapeHtml(examTitle)}
          </div>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:12.5px;">
          <thead>
            <tr style="background:#075a54;color:#ffffff;">
              <th style="border:1px solid #075a54;padding:9px 10px;text-align:left;width:30%;">SUBJECT</th>
              <th style="border:1px solid #075a54;padding:9px 10px;text-align:left;">DETAILS</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      `;
      document.body.appendChild(wrapper);
      const canvas = await html2canvas(wrapper, { scale: 2, backgroundColor: '#ffffff' });
      document.body.removeChild(wrapper);

      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
      const imgData = canvas.toDataURL('image/png');
      pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, Math.min(pdfHeight, pdf.internal.pageSize.getHeight()));
      pdf.save(`Exam_Mark_Settings_${updClass || 'All'}_${updYear || '2026'}.pdf`);
      setFeedback({ type: 'success', text: 'PDF downloaded successfully.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'PDF export failed.' });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={feedback} onClose={() => setFeedback(null)} />

      {/* Top Underline 2-Tab Bar (exact snapshot match) */}
      <div className="border-b border-[#b9ddd5] flex items-center gap-1 overflow-x-auto">
        {[
          { id: 'create' as const, label: 'Exam mark settings' },
          { id: 'update' as const, label: 'Update mark settings' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 text-sm font-semibold border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
              tab === t.id
                ? 'border-[#0f8f7f] text-[#0f8f7f]'
                : 'border-transparent text-[#64748b] hover:text-[#0f8f7f]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'create' ? (
        <div className="mt-[10px]">
          <FloatingSectionCard badge="Exam mark settings">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto] gap-x-[14px]">
              <div className="mb-[14px]">
                <TealSelect label="Academic Year" required value={academicYear} placeholder="Select academic year" options={yearOptions} onChange={setAcademicYear} />
              </div>
              <div className="mb-[14px]">
                <TealSelect label="Department" required value={department} placeholder="Select department" options={deptOptions} onChange={setDepartment} />
              </div>
              <div className="mb-[14px]">
                <TealSelect label="Class" required value={className} placeholder="Select class" options={classOptions} onChange={setClassName} />
              </div>
              <div className="mb-[14px]">
                <TealSelect label="Semester exam name" required value={examId} placeholder="Select exam" options={examOptions} onChange={setExamId} />
              </div>
              <div className="mb-[14px] flex flex-col justify-end lg:mt-[27px]">
                <button
                  type="button"
                  onClick={() => setHasSearched(true)}
                  className="w-full lg:min-w-[130px] min-h-[45px] rounded-[8px] px-4 text-white text-[14px] font-semibold cursor-pointer"
                  style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
                >
                  Search
                </button>
              </div>
            </div>
          </FloatingSectionCard>

          <FloatingSectionCard badge="Exam mark settings" className="mt-[22px]">
            <div className="text-[13.5px] font-bold text-[#12343a] mb-2">Select subjects</div>
            <div className="rounded-[12px] border border-[#98d9cc]/90 overflow-hidden mb-4">
              {availableSubjects.length === 0 ? (
                <TealEmptyBox title="No data found" />
              ) : (
                <div className="p-3.5 flex flex-wrap gap-2 bg-white">
                  {availableSubjects.map((sub) => {
                    const active = selectedSubjectIds.includes(sub.id);
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() =>
                          setSelectedSubjectIds((prev) =>
                            prev.includes(sub.id) ? prev.filter((x) => x !== sub.id) : [...prev, sub.id]
                          )
                        }
                        className={`px-3 py-1.5 rounded-[8px] border text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                          active
                            ? 'bg-[#075a54] border-[#075a54] text-white'
                            : 'bg-white border-[#b9ddd5] text-[#12343a] hover:bg-[#eef8f5]'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5" />}
                        <span>{sub.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="text-[13.5px] font-bold text-[#12343a] mb-2">
              Select exam codes from the list
            </div>
            <div className="rounded-[12px] border border-[#98d9cc]/90 overflow-hidden mb-4">
              {availableCodes.length === 0 ? (
                <TealEmptyBox title="No exam codes available" />
              ) : (
                <div className="p-3.5 flex flex-wrap gap-2 bg-white">
                  {availableCodes.map((c) => {
                    const active = selectedCodeIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() =>
                          setSelectedCodeIds((prev) =>
                            prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                          )
                        }
                        className={`px-3 py-1.5 rounded-[8px] border text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                          active
                            ? 'bg-[#075a54] border-[#075a54] text-white'
                            : 'bg-white border-[#b9ddd5] text-[#12343a] hover:bg-[#eef8f5]'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5" />}
                        <span>
                          {c.label}: {c.code}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-x-[14px]">
              <div className="mb-[14px]">
                <TealSelect
                  label="Overall pass rules (after conversion)"
                  required
                  value={overallPassRule}
                  placeholder="Select overall pass rules"
                  options={OVERALL_PASS_RULES}
                  onChange={setOverallPassRule}
                />
              </div>
              <div className="mb-[14px]">
                <div className="text-[14px] leading-[22px] text-[#12343a] mb-[5px]">
                  Overall pass mark (%)<span className="text-[#ef4444] ml-0.5">*</span>
                </div>
                <input
                  type="text"
                  inputMode="decimal"
                  value={overallPassMarkPct}
                  onChange={(e) => setOverallPassMarkPct(e.target.value.replace(/[^0-9.]/g, ''))}
                  placeholder="Enter overall pass mark"
                  className="w-full h-[45px] rounded-[8px] border border-[#b9ddd5] bg-white px-[14px] text-[14px] text-[#12343a] placeholder:text-[#86aaa6] outline-none focus:border-[#5dcbbb]"
                />
              </div>
              <div className="mb-[14px]">
                <TealSelect
                  label="Rounding method"
                  required
                  value={roundingMethod}
                  placeholder="Select rounding method"
                  options={ROUNDING_OPTIONS}
                  onChange={setRoundingMethod}
                />
              </div>
            </div>

            <button
              type="button"
              disabled={!canEdit || saving}
              onClick={() => void handleSave()}
              className="w-full sm:w-auto sm:min-w-[140px] min-h-[43px] rounded-[8px] px-[20px] text-white text-[14px] font-semibold disabled:opacity-60 cursor-pointer"
              style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
          </FloatingSectionCard>
        </div>
      ) : (
        <div className="mt-[10px]">
          {/* Card 1: Filter Card inside white bordered container */}
          <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px]">
            <FloatingSectionCard badge="Update mark settings">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-[14px]">
                <div className="mb-[14px]">
                  <TealSelect
                    label="Academic Year"
                    required
                    value={updYear}
                    placeholder="Select academic year"
                    options={yearOptions}
                    onChange={setUpdYear}
                  />
                </div>
                <div className="mb-[14px]">
                  <TealSelect
                    label="Department"
                    required
                    value={updDept}
                    placeholder="Select department"
                    options={deptOptions}
                    onChange={(d) => {
                      setUpdDept(d);
                      setUpdClass('');
                    }}
                  />
                </div>
                <div className="mb-[14px]">
                  <TealSelect
                    label="Class"
                    required
                    value={updClass}
                    placeholder="Select class"
                    options={updClassOptions}
                    onChange={setUpdClass}
                  />
                </div>
                <div className="mb-[14px] md:col-span-2 lg:col-span-3">
                  <TealSelect
                    label="Semester exam name"
                    required
                    value={updExamId}
                    placeholder="Select exam"
                    options={examOptions}
                    onChange={setUpdExamId}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setUpdSearched(true);
                  setCurrentPage(1);
                  setSelectedRowIds(new Set());
                }}
                className="w-full min-h-[43px] rounded-[8px] px-[14px] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <circle cx="11" cy="11" r="7" stroke="white" strokeWidth="2.1" />
                  <path d="M20 20L16 16" stroke="white" strokeWidth="2.1" strokeLinecap="round" />
                </svg>
                <span>Search</span>
              </button>
            </FloatingSectionCard>
          </div>

          {/* Card 2: Results Card */}
          <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-[10px] sm:p-[16px] mt-[12px]">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
              <div className="text-[13px] font-bold text-[#12343a]">
                Exam mark settings
              </div>
              <button
                type="button"
                disabled={!canEdit || saving}
                onClick={openAddSubjectModal}
                className="min-h-[38px] rounded-[8px] px-3.5 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
              >
                <Plus className="w-4 h-4" />
                <span>Add subject</span>
              </button>
            </div>

            {/* 4 Action Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 mb-3">
              <button
                type="button"
                disabled={!canEdit || selectedRowIds.size === 0 || saving}
                onClick={() => void handleDeleteSelectedRows()}
                className="w-full min-h-[43px] rounded-[8px] px-[14px] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete selected</span>
              </button>

              <button
                type="button"
                disabled={!canEdit || selectedRowIds.size === 0 || saving}
                onClick={openBulkUpdateModal}
                className="w-full min-h-[43px] rounded-[8px] px-[14px] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                style={{ background: 'linear-gradient(135deg, #22a06b 0%, #146c43 100%)' }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <path d="M20 6L9 17L4 12" stroke="white" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>Update selected</span>
              </button>

              <button
                type="button"
                disabled={!canEdit || selectedRowIds.size === 0 || saving}
                onClick={() => {
                  setCopyTargetClass('');
                  setCopyTargetExamId('');
                  setShowCopyModal(true);
                }}
                className="w-full min-h-[43px] rounded-[8px] px-[14px] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <rect x="9" y="9" width="11" height="11" rx="2" stroke="white" strokeWidth="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" stroke="white" strokeWidth="2" />
                </svg>
                <span>Copy to</span>
              </button>

              <button
                type="button"
                disabled={exportingPdf || filteredMarkRows.length === 0}
                onClick={() => void handleDownloadPdf()}
                className="w-full min-h-[43px] rounded-[8px] px-[14px] text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                style={{ background: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)' }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Z"
                    stroke="white"
                    strokeWidth="2"
                    strokeLinejoin="round"
                  />
                  <path d="M14 2v6h6M8 13h8M8 17h6" stroke="white" strokeWidth="2" strokeLinecap="round" />
                </svg>
                <span>{exportingPdf ? 'Exporting...' : 'Download PDF'}</span>
              </button>
            </div>

            {/* Toolbar: Total records + Clear + Search */}
            <div className="mb-3 space-y-2">
              <div className="text-[13px] font-bold text-[#12343a]">
                Total records: {filteredMarkRows.length}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setUpdKeyword('');
                    setSelectedRowIds(new Set());
                    setCurrentPage(1);
                  }}
                  className="border border-[#0f8f7f]/60 bg-transparent text-[#0f8f7f] rounded-[10px] px-4 min-h-[43px] font-semibold text-[13.5px] inline-flex items-center justify-center gap-2 shrink-0 hover:bg-[#eef8f5] transition-colors cursor-pointer"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
                    <path d="M18 6L6 18M6 6L18 18" stroke="#075a54" strokeWidth="2.2" strokeLinecap="round" />
                  </svg>
                  <span>Clear</span>
                </button>
                <input
                  type="text"
                  value={updKeyword}
                  onChange={(e) => {
                    setUpdKeyword(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="Search"
                  className="flex-1 min-w-0 h-[43px] rounded-[8px] border border-[#b9ddd5] bg-white px-[10.5px] text-sm text-[#12343a] placeholder:text-[#64748b] outline-none focus:border-[#5dcbbb]"
                  style={{ boxShadow: '0px 1px 2px rgba(18, 18, 23, 0.05)' }}
                />
              </div>
            </div>

            {/* Data Table */}
            <div className="rounded-[16px] border border-[#98d9cc]/90 bg-white overflow-hidden shadow-sm">
              {filteredMarkRows.length === 0 ? (
                <TealEmptyBox
                  title="No mark settings found"
                  subtitle='Click "Add subject" above to add a subject and mark details.'
                />
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse min-w-[540px]">
                      <thead>
                        <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                          <th className="w-[50px] px-3 py-[12px] border-r border-white/10 text-center">
                            <button
                              type="button"
                              aria-label="Select all subjects"
                              onClick={toggleSelectAllPage}
                              className={`w-[18px] h-[18px] rounded-[4px] border-[1.5px] mx-auto flex items-center justify-center cursor-pointer transition-colors ${
                                allPageSelected
                                  ? 'bg-[#0f8f7f] border-[#0f8f7f] text-white'
                                  : 'bg-white/90 border-white/70'
                              }`}
                            >
                              {allPageSelected && <Check className="w-3 h-3" strokeWidth={3} />}
                            </button>
                          </th>
                          <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8] text-left min-w-[140px]">
                            Subject
                          </th>
                          <th className="px-[16px] py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8] text-left min-w-[260px]">
                            Details
                          </th>
                          <th className="px-[12px] py-[12px] text-[11.5px] font-bold uppercase tracking-[0.5px] text-[#f0fbf8] text-center w-[96px]">
                            Action
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedRows.map((row, idx) => {
                          const checked = selectedRowIds.has(row.rowId);
                          return (
                            <tr
                              key={row.rowId}
                              className={`border-b border-[#e5f3ef] last:border-b-0 ${
                                checked
                                  ? 'bg-[#d9f3ec]'
                                  : idx % 2 === 1
                                    ? 'bg-[#e1f5f0]/60'
                                    : 'bg-white'
                              }`}
                            >
                              <td className="px-3 py-[12px] border-r border-[#e5f3ef] text-center align-middle">
                                <button
                                  type="button"
                                  aria-label={`Select ${row.subjectName}`}
                                  onClick={() => toggleSelectRow(row.rowId)}
                                  className={`w-[18px] h-[18px] rounded-[4px] border-[1.5px] mx-auto flex items-center justify-center cursor-pointer transition-colors ${
                                    checked
                                      ? 'bg-[#0f8f7f] border-[#0f8f7f] text-white'
                                      : 'bg-white border-[#b9ddd5]'
                                  }`}
                                >
                                  {checked && <Check className="w-3 h-3" strokeWidth={3} />}
                                </button>
                              </td>
                              <td className="px-[16px] py-[12px] border-r border-[#e5f3ef] text-[13.5px] font-medium text-[#12343a] align-middle">
                                {row.subjectName}
                              </td>
                              <td className="px-[16px] py-[12px] border-r border-[#e5f3ef] text-[12.5px] leading-[19px] text-[#12343a] align-middle">
                                {row.lines.map((line, i) => (
                                  <div key={i}>{line}</div>
                                ))}
                              </td>
                              <td className="px-[10px] py-[10px] text-center align-middle">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={!canEdit || saving}
                                    onClick={() => openSingleEditModal(row)}
                                    className="p-2 rounded-[8px] bg-[#e5f8f4] text-[#075a54] hover:bg-[#cdeee7] cursor-pointer disabled:opacity-40"
                                    title="Edit"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!canEdit || saving}
                                    onClick={() => void deleteRowsByIds(new Set([row.rowId]))}
                                    className="p-2 rounded-[8px] bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer disabled:opacity-40"
                                    title="Delete"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <TealPagination
                    totalCount={filteredMarkRows.length}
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
        </div>
      )}

      {/* Bulk Update Marks Modal */}
      {showUpdateModal && (
        <div className="fixed inset-0 z-[200] bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white border border-[#b9ddd5] rounded-[14px] w-full max-w-[460px] shadow-xl overflow-hidden">
            <div
              className="px-4 py-3 flex items-center justify-between text-white"
              style={{ background: 'linear-gradient(135deg, #22a06b 0%, #146c43 100%)' }}
            >
              <span className="font-semibold text-[15px]">
                Update selected ({editingRowIds.length})
              </span>
              <button
                type="button"
                onClick={() => setShowUpdateModal(false)}
                className="p-1 rounded-md hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[13px] text-[#12343a] block mb-1">WR Total</label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    value={editWrMax}
                    onChange={(e) => setEditWrMax(e.target.value)}
                    className="w-full h-[40px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px] outline-none focus:border-[#5dcbbb]"
                  />
                </div>
                <div>
                  <label className="text-[13px] text-[#12343a] block mb-1">WR Pass</label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    value={editWrPass}
                    onChange={(e) => setEditWrPass(e.target.value)}
                    className="w-full h-[40px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px] outline-none focus:border-[#5dcbbb]"
                  />
                </div>
                <div>
                  <label className="text-[13px] text-[#12343a] block mb-1">MCQ Total</label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    value={editMcqMax}
                    onChange={(e) => setEditMcqMax(e.target.value)}
                    className="w-full h-[40px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px] outline-none focus:border-[#5dcbbb]"
                  />
                </div>
                <div>
                  <label className="text-[13px] text-[#12343a] block mb-1">MCQ Pass</label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    value={editMcqPass}
                    onChange={(e) => setEditMcqPass(e.target.value)}
                    className="w-full h-[40px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px] outline-none focus:border-[#5dcbbb]"
                  />
                </div>
                <div>
                  <label className="text-[13px] text-[#12343a] block mb-1">PR Total</label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    value={editPrMax}
                    onChange={(e) => setEditPrMax(e.target.value)}
                    className="w-full h-[40px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px] outline-none focus:border-[#5dcbbb]"
                  />
                </div>
                <div>
                  <label className="text-[13px] text-[#12343a] block mb-1">PR Pass</label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    value={editPrPass}
                    onChange={(e) => setEditPrPass(e.target.value)}
                    className="w-full h-[40px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px] outline-none focus:border-[#5dcbbb]"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowUpdateModal(false)}
                  className="px-4 min-h-[40px] rounded-[8px] border border-[#b9ddd5] text-[#12343a] text-[13.5px] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleBulkUpdateMarks()}
                  className="px-5 min-h-[40px] rounded-[8px] text-white text-[13.5px] font-semibold disabled:opacity-60 cursor-pointer"
                  style={{ background: 'linear-gradient(135deg, #22a06b 0%, #146c43 100%)' }}
                >
                  {saving ? 'Updating...' : 'Update'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Copy To Modal */}
      {showCopyModal && (
        <div className="fixed inset-0 z-[200] bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white border border-[#b9ddd5] rounded-[14px] w-full max-w-[440px] shadow-xl overflow-hidden">
            <div
              className="px-4 py-3 flex items-center justify-between text-white"
              style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
            >
              <span className="font-semibold text-[15px]">
                Copy selected ({selectedRowIds.size})
              </span>
              <button
                type="button"
                onClick={() => setShowCopyModal(false)}
                className="p-1 rounded-md hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3.5">
              <TealSelect
                label="Target Class"
                required
                value={copyTargetClass}
                placeholder="Select target class"
                options={updClassOptions}
                onChange={setCopyTargetClass}
              />
              <TealSelect
                label="Target Semester exam"
                required
                value={copyTargetExamId}
                placeholder="Select target exam"
                options={examOptions}
                onChange={setCopyTargetExamId}
              />
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCopyModal(false)}
                  className="px-4 min-h-[40px] rounded-[8px] border border-[#b9ddd5] text-[#12343a] text-[13.5px] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleCopyMarks()}
                  className="px-5 min-h-[40px] rounded-[8px] text-white text-[13.5px] font-semibold disabled:opacity-60 cursor-pointer"
                  style={{ background: 'linear-gradient(135deg, #1889a7 0%, #0e687f 100%)' }}
                >
                  {saving ? 'Copying...' : 'Copy'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Add Subject & Details Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-[200] bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white border border-[#b9ddd5] rounded-[14px] w-full max-w-[480px] shadow-xl overflow-hidden">
            <div
              className="px-4 py-3 flex items-center justify-between text-white"
              style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
            >
              <span className="font-semibold text-[15px]">Add subject & mark details</span>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 rounded-md hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3.5">
              {/* Toggle: Existing vs Custom Subject */}
              <div className="flex rounded-[8px] border border-[#b9ddd5] overflow-hidden text-[13px] font-semibold">
                <button
                  type="button"
                  onClick={() => setAddMode('existing')}
                  className={`flex-1 py-2 cursor-pointer transition-colors ${
                    addMode === 'existing'
                      ? 'bg-[#075a54] text-white'
                      : 'bg-white text-[#075a54] hover:bg-[#eef8f5]'
                  }`}
                >
                  Select subject
                </button>
                <button
                  type="button"
                  onClick={() => setAddMode('custom')}
                  className={`flex-1 py-2 cursor-pointer transition-colors ${
                    addMode === 'custom'
                      ? 'bg-[#075a54] text-white'
                      : 'bg-white text-[#075a54] hover:bg-[#eef8f5]'
                  }`}
                >
                  New subject
                </button>
              </div>

              {addMode === 'existing' ? (
                <TealSelect
                  label="Subject"
                  required
                  value={addSubjectId}
                  placeholder="Select subject"
                  options={allActiveSubjectOptions}
                  onChange={setAddSubjectId}
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_130px] gap-3">
                  <div>
                    <label className="text-[13px] text-[#12343a] block mb-1">
                      Subject name<span className="text-[#ef4444] ml-0.5">*</span>
                    </label>
                    <input
                      type="text"
                      value={addCustomName}
                      onChange={(e) => setAddCustomName(e.target.value)}
                      placeholder="e.g. Bangla 1st"
                      className="w-full h-[42px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px] outline-none focus:border-[#5dcbbb]"
                    />
                  </div>
                  <div>
                    <label className="text-[13px] text-[#12343a] block mb-1">Code</label>
                    <input
                      type="text"
                      value={addCustomCode}
                      onChange={(e) => setAddCustomCode(e.target.value)}
                      placeholder="e.g. 101"
                      className="w-full h-[42px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px] outline-none focus:border-[#5dcbbb]"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[13px] text-[#12343a] block mb-1">WR Total</label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    min="0"
                    value={addWrMax}
                    onChange={(e) => setAddWrMax(e.target.value)}
                    className="w-full h-[40px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px] outline-none focus:border-[#5dcbbb]"
                  />
                </div>
                <div>
                  <label className="text-[13px] text-[#12343a] block mb-1">WR Pass</label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    min="0"
                    value={addWrPass}
                    onChange={(e) => setAddWrPass(e.target.value)}
                    className="w-full h-[40px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px] outline-none focus:border-[#5dcbbb]"
                  />
                </div>
                <div>
                  <label className="text-[13px] text-[#12343a] block mb-1">MCQ Total</label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    min="0"
                    value={addMcqMax}
                    onChange={(e) => setAddMcqMax(e.target.value)}
                    className="w-full h-[40px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px] outline-none focus:border-[#5dcbbb]"
                  />
                </div>
                <div>
                  <label className="text-[13px] text-[#12343a] block mb-1">MCQ Pass</label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    min="0"
                    value={addMcqPass}
                    onChange={(e) => setAddMcqPass(e.target.value)}
                    className="w-full h-[40px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px] outline-none focus:border-[#5dcbbb]"
                  />
                </div>
                <div>
                  <label className="text-[13px] text-[#12343a] block mb-1">PR Total</label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    min="0"
                    value={addPrMax}
                    onChange={(e) => setAddPrMax(e.target.value)}
                    className="w-full h-[40px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px] outline-none focus:border-[#5dcbbb]"
                  />
                </div>
                <div>
                  <label className="text-[13px] text-[#12343a] block mb-1">PR Pass</label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    min="0"
                    value={addPrPass}
                    onChange={(e) => setAddPrPass(e.target.value)}
                    className="w-full h-[40px] rounded-[8px] border border-[#b9ddd5] px-3 text-[13.5px] outline-none focus:border-[#5dcbbb]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 min-h-[40px] rounded-[8px] border border-[#b9ddd5] text-[#12343a] text-[13.5px] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleAddSubjectMark()}
                  className="px-5 min-h-[40px] rounded-[8px] text-white text-[13.5px] font-semibold disabled:opacity-60 cursor-pointer"
                  style={{ background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }}
                >
                  {saving ? 'Saving...' : 'Add & Save'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
