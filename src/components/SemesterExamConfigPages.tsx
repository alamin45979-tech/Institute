import React, { useMemo, useState } from 'react';
import { Check, Trash2 } from 'lucide-react';
import { saveExamSetupMeta } from '../services/examService';
import type {
  AcademicMasterPayload,
  ClassMappingsPayload,
  ClassTestMappingItem,
  ExamGeneralConfigRule,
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
                    type="number"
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

  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [selectedCodeIds, setSelectedCodeIds] = useState<string[]>([]);
  const [overallPassRule, setOverallPassRule] = useState('');
  const [overallPassMarkPct, setOverallPassMarkPct] = useState('');
  const [roundingMethod, setRoundingMethod] = useState('');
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
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        semMarkSettings: [item, ...others],
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setFeedback({ type: 'success', text: 'Exam mark settings saved successfully.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSetting = async (id: string) => {
    if (!canEdit) return;
    setSaving(true);
    try {
      const res = await saveExamSetupMeta(institute, currentUid, examSetup, {
        semMarkSettings: (examSetup.semMarkSettings || []).filter((m) => m.id !== id),
      });
      onExamSetupUpdated(res.examSetup, res.nextStats);
      setFeedback({ type: 'success', text: 'Mark setting deleted.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-full bg-[#eef8f5] -m-3 sm:-m-5 p-[10px] sm:p-[16px]">
      <TealToast feedback={feedback} onClose={() => setFeedback(null)} />

      {/* Top 2-Tab Bar */}
      <div className="bg-white border border-[#b9ddd5] rounded-[12px] p-1.5 inline-flex flex-wrap gap-1.5 mb-4">
        {[
          { id: 'create' as const, label: 'Exam mark settings' },
          { id: 'update' as const, label: 'Update mark settings' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded-[8px] text-[13.5px] font-semibold transition-colors cursor-pointer ${
              tab === t.id ? 'text-white shadow-sm' : 'text-[#075a54] hover:bg-[#eef8f5]'
            }`}
            style={
              tab === t.id
                ? { background: 'linear-gradient(135deg, #0f8f7f 0%, #075a54 100%)' }
                : undefined
            }
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'create' ? (
        <>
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
        </>
      ) : (
        <FloatingSectionCard badge="Update mark settings">
          <div className="text-[14px] font-bold text-[#12343a] mb-3">
            Total records: {(examSetup.semMarkSettings || []).length}
          </div>
          <div className="overflow-hidden bg-white rounded-[16px] border border-[#98d9cc]/90 shadow-sm">
            {(examSetup.semMarkSettings || []).length === 0 ? (
              <TealEmptyBox title="No mark settings saved yet" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse min-w-[680px]">
                  <thead>
                    <tr style={{ background: 'linear-gradient(135deg, #075a54 0%, #03312f 100%)' }}>
                      <th className="px-4 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Year / Class</th>
                      <th className="px-4 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Semester Exam</th>
                      <th className="px-4 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-left">Pass Rule</th>
                      <th className="px-4 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-center">Pass %</th>
                      <th className="px-4 py-[12px] border-r border-white/10 text-[11.5px] font-bold uppercase text-[#f0fbf8] text-center">Rounding</th>
                      <th className="px-4 py-[12px] text-[11.5px] font-bold uppercase text-[#f0fbf8] text-center w-[90px]">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(examSetup.semMarkSettings || []).map((m, idx) => (
                      <tr key={m.id} className={`border-b border-[#e5f3ef] ${idx % 2 === 1 ? 'bg-[#e1f5f0]/60' : 'bg-white'}`}>
                        <td className="px-4 py-[11px] border-r border-[#e5f3ef] text-[13.5px]">{m.academicYear} · {m.className}</td>
                        <td className="px-4 py-[11px] border-r border-[#e5f3ef] text-[13.5px] font-medium">{examNameMap.get(m.examId) || m.examId}</td>
                        <td className="px-4 py-[11px] border-r border-[#e5f3ef] text-[13px]">{m.overallPassRule}</td>
                        <td className="px-4 py-[11px] border-r border-[#e5f3ef] text-[13px] text-center tabular-nums">{m.overallPassMarkPct}%</td>
                        <td className="px-4 py-[11px] border-r border-[#e5f3ef] text-[13px] text-center">{m.roundingMethod}</td>
                        <td className="px-4 py-[10px] text-center">
                          <button
                            type="button"
                            disabled={!canEdit || saving}
                            onClick={() => void handleDeleteSetting(m.id)}
                            className="p-2 rounded-[8px] bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </FloatingSectionCard>
      )}
    </div>
  );
};
