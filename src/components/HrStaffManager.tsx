import React, { useEffect, useMemo, useState } from 'react';
import {
  BookUser,
  Camera,
  CheckCircle2,
  Download,
  Edit3,
  Plus,
  Printer,
  Search,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import {
  hasDigitsInName,
  isValidPhone11,
  sanitizeNameOnly,
  sanitizePhoneInput,
} from '../lib/inputValidation';
import { compressImageFileToDataUrl } from '../lib/imageUtils';
import { saveHrAssignments, saveHrDirectory } from '../services/hrService';
import { syncInstitutePrincipalFromHr } from '../services/portalService';
import type {
  AcademicMasterPayload,
  ClassTeacherAssignment,
  HrAssignmentsPayload,
  Institute,
  InstituteStats,
  StaffCategory,
  StaffGender,
  StaffMemberRecord,
  SubjectTeacherAssignment,
  SubjectsPayload,
} from '../types/portal';

interface HrStaffManagerProps {
  mode: 'hr-staff' | 'hr-assign';
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  canSyncPrincipal?: boolean;
  masterConfig: AcademicMasterPayload;
  subjectsConfig: SubjectsPayload;
  staff: StaffMemberRecord[];
  assignments: HrAssignmentsPayload;
  initialAssignTab?: 'class' | 'subject';
  onStaffUpdated: (nextStaff: StaffMemberRecord[], nextStats: InstituteStats) => void;
  onInstituteUpdated?: (patch: Partial<Institute>) => void;
  onAssignmentsUpdated: (next: HrAssignmentsPayload) => void;
}

const DESIGNATION_SUGGESTIONS: Record<StaffCategory, string[]> = {
  Teacher: [
    'Principal',
    'Vice Principal',
    'Headmaster',
    'Assistant Headmaster',
    'Senior Teacher',
    'Assistant Teacher',
    'Lecturer',
    'Assistant Professor',
    'Muhaddith',
    'Qari / Hifz Teacher',
  ],
  'Admin Staff': ['Office Admin', 'Computer Operator', 'Head Clerk', 'Registrar'],
  Accountant: ['Chief Accountant', 'Accounts Officer', 'Cashier'],
  'Support Staff': ['Lab Assistant', 'Librarian', 'Office Assistant (MLSS)', 'Night Guard'],
};

export const HrStaffManager: React.FC<HrStaffManagerProps> = ({
  mode,
  institute,
  currentUid,
  canEdit,
  canSyncPrincipal = false,
  masterConfig,
  subjectsConfig,
  staff,
  assignments,
  initialAssignTab,
  onStaffUpdated,
  onInstituteUpdated,
  onAssignmentsUpdated,
}) => {
  const { tx } = useLanguage();
  // Directory filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | StaffCategory>('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'inactive'>('ALL');

  // Add / Edit Staff Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [formState, setFormState] = useState<Omit<StaffMemberRecord, 'id'>>({
    employeeCode: '',
    name: '',
    roleCategory: 'Teacher',
    designation: 'Assistant Teacher',
    department: masterConfig.departments[0] || 'School',
    phone: '',
    email: '',
    gender: 'Male',
    joiningDate: new Date().toISOString().slice(0, 10),
    qualification: 'Masters / B.Ed',
    basicSalary: 18000,
    allowances: 4500,
    photoDataUrl: '',
    status: 'active',
  });

  // Assignments state
  const [assignTab, setAssignTab] = useState<'class' | 'subject'>(initialAssignTab || 'class');

  useEffect(() => {
    if (initialAssignTab) setAssignTab(initialAssignTab);
  }, [initialAssignTab]);
  const [ctYear, setCtYear] = useState(masterConfig.activeYear || masterConfig.academicYears[0] || '2026');
  const [ctDept, setCtDept] = useState(masterConfig.departments[0] || 'School');
  const [ctClass, setCtClass] = useState(masterConfig.classes[0] || 'Six');
  const [ctShift, setCtShift] = useState(masterConfig.shifts[0] || 'Day');
  const [ctSection, setCtSection] = useState(masterConfig.sections[0] || 'A');
  const [ctStaffId, setCtStaffId] = useState('');

  const [stYear, setStYear] = useState(masterConfig.activeYear || masterConfig.academicYears[0] || '2026');
  const [stDept, setStDept] = useState(masterConfig.departments[0] || 'School');
  const [stSubjectId, setStSubjectId] = useState(subjectsConfig.items[0]?.id || '');
  const [stStaffId, setStStaffId] = useState('');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const filteredStaff = useMemo(() => {
    const q = search.trim().toLowerCase();
    return staff.filter((s) => {
      if (categoryFilter !== 'ALL' && s.roleCategory !== categoryFilter) return false;
      if (deptFilter !== 'ALL' && s.department !== deptFilter) return false;
      if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.employeeCode.toLowerCase().includes(q) ||
        s.designation.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q)
      );
    });
  }, [staff, search, categoryFilter, deptFilter, statusFilter]);

  const metrics = useMemo(() => {
    const active = staff.filter((s) => s.status === 'active');
    const teachers = active.filter((s) => s.roleCategory === 'Teacher');
    const monthlyPayroll = active.reduce((acc, s) => acc + s.basicSalary + s.allowances, 0);
    return {
      total: staff.length,
      activeCount: active.length,
      teacherCount: teachers.length,
      monthlyPayroll,
    };
  }, [staff]);

  const activeTeachersAndStaff = useMemo(
    () => staff.filter((s) => s.status === 'active').sort((a, b) => a.name.localeCompare(b.name)),
    [staff]
  );

  const openAddModal = () => {
    const nextNum = String(staff.length + 1).padStart(3, '0');
    setEditingId(null);
    setFormState({
      employeeCode: `${institute.code}-EMP-${nextNum}`,
      name: '',
      roleCategory: 'Teacher',
      designation: 'Assistant Teacher',
      department: masterConfig.departments[0] || 'School',
      phone: '',
      email: '',
      gender: 'Male',
      joiningDate: new Date().toISOString().slice(0, 10),
      qualification: 'Masters / Fazil',
      basicSalary: 18000,
      allowances: 4500,
      photoDataUrl: '',
      status: 'active',
    });
    setModalOpen(true);
  };

  const openEditModal = (rec: StaffMemberRecord) => {
    setEditingId(rec.id);
    setFormState({
      employeeCode: rec.employeeCode,
      name: rec.name,
      roleCategory: rec.roleCategory,
      designation: rec.designation,
      department: rec.department,
      phone: rec.phone,
      email: rec.email,
      gender: rec.gender,
      joiningDate: rec.joiningDate,
      qualification: rec.qualification,
      basicSalary: rec.basicSalary,
      allowances: rec.allowances,
      photoDataUrl: rec.photoDataUrl || '',
      status: rec.status,
    });
    setModalOpen(true);
  };

  const handleStaffPhotoChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    if (!canEdit) return;
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setProcessingPhoto(true);
    try {
      const compressed = await compressImageFileToDataUrl(file, {
        maxDimension: 200,
        maxChars: 75000,
      });
      setFormState((prev) => ({ ...prev, photoDataUrl: compressed }));
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : tx('Unable to process selected photo.', 'ছবিটি প্রসেস করা যায়নি।'),
      });
    } finally {
      setProcessingPhoto(false);
    }
  };

  const isHeadDesignation = (designation: string) => {
    const d = designation.trim().toLowerCase();
    return (
      d === 'principal' ||
      d === 'headmaster' ||
      d === 'head teacher' ||
      d === 'muhtamim' ||
      d === 'acting principal'
    );
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!formState.name.trim() || !formState.employeeCode.trim()) {
      setFeedback({ type: 'error', text: 'Employee ID and Full Name are required.' });
      return;
    }
    if (hasDigitsInName(formState.name)) {
      setFeedback({
        type: 'error',
        text: tx('Full Name cannot contain numbers.', 'নামে কোনো সংখ্যা ব্যবহার করা যাবে না।'),
      });
      return;
    }
    if (formState.phone.trim() && !isValidPhone11(formState.phone)) {
      setFeedback({
        type: 'error',
        text: tx(
          'Phone Number must be exactly 11 digits.',
          'মোবাইল নাম্বার অবশ্যই ১১ ডিজিটের হতে হবে।'
        ),
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const normalized: StaffMemberRecord = {
        id: editingId || `stf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        ...formState,
        employeeCode: formState.employeeCode.trim(),
        name: formState.name.trim(),
        designation: formState.designation.trim() || 'Staff',
        phone: formState.phone.trim(),
        email: formState.email.trim(),
        qualification: formState.qualification.trim(),
        basicSalary: Math.max(0, Number(formState.basicSalary) || 0),
        allowances: Math.max(0, Number(formState.allowances) || 0),
        photoDataUrl: formState.photoDataUrl || '',
      };

      const nextList = editingId
        ? staff.map((s) => (s.id === editingId ? normalized : s))
        : [normalized, ...staff];

      const res = await saveHrDirectory(institute, currentUid, nextList);
      onStaffUpdated(res.directory.staff, res.nextStats);

      if (canSyncPrincipal && isHeadDesignation(normalized.designation)) {
        const principalPatch = {
          principalName: normalized.name,
          principalPhotoUrl: normalized.photoDataUrl || '',
        };
        await syncInstitutePrincipalFromHr(institute.id, principalPatch);
        onInstituteUpdated?.(principalPatch);
      }

      setModalOpen(false);
      setFeedback({
        type: 'success',
        text: editingId
          ? `Updated record for ${normalized.name}.`
          : `Added ${normalized.name} to staff directory.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save staff record.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (rec: StaffMemberRecord) => {
    if (!canEdit) return;
    setSaving(true);
    setFeedback(null);
    try {
      const nextStatus: 'active' | 'inactive' = rec.status === 'active' ? 'inactive' : 'active';
      const nextList = staff.map((s) => (s.id === rec.id ? { ...s, status: nextStatus } : s));
      const res = await saveHrDirectory(institute, currentUid, nextList);
      onStaffUpdated(res.directory.staff, res.nextStats);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update staff status.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Employee ID',
      'Name',
      'Category',
      'Designation',
      'Department',
      'Phone',
      'Email',
      'Gender',
      'Joining Date',
      'Basic Salary',
      'Allowances',
      'Status',
    ];
    const lines = filteredStaff.map((s) =>
      [
        s.employeeCode,
        s.name,
        s.roleCategory,
        s.designation,
        s.department,
        s.phone,
        s.email,
        s.gender,
        s.joiningDate,
        String(s.basicSalary),
        String(s.allowances),
        s.status,
      ]
        .map((v) => `"${v.replace(/"/g, '""')}"`)
        .join(',')
    );
    const csv = [headers.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${institute.code}_staff_directory.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleAssignClassTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const picked = activeTeachersAndStaff.find((s) => s.id === ctStaffId);
    if (!picked) {
      setFeedback({ type: 'error', text: 'Select a teacher or staff member first.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const filteredExisting = assignments.classTeachers.filter(
        (c) =>
          !(
            c.academicYear === ctYear &&
            c.department === ctDept &&
            c.className === ctClass &&
            c.shift === ctShift &&
            c.section === ctSection
          )
      );
      const nextItem: ClassTeacherAssignment = {
        id: `ct_${Date.now()}`,
        academicYear: ctYear,
        department: ctDept,
        className: ctClass,
        shift: ctShift,
        section: ctSection,
        staffId: picked.id,
        staffName: picked.name,
        employeeCode: picked.employeeCode,
      };
      const nextPayload: HrAssignmentsPayload = {
        ...assignments,
        classTeachers: [nextItem, ...filteredExisting],
      };
      const saved = await saveHrAssignments(institute.id, currentUid, nextPayload);
      onAssignmentsUpdated(saved);
      setFeedback({
        type: 'success',
        text: `Assigned ${picked.name} as Class Teacher for ${ctClass} (${ctSection}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save class teacher assignment.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveClassTeacher = async (id: string) => {
    if (!canEdit) return;
    setSaving(true);
    setFeedback(null);
    try {
      const nextPayload: HrAssignmentsPayload = {
        ...assignments,
        classTeachers: assignments.classTeachers.filter((c) => c.id !== id),
      };
      const saved = await saveHrAssignments(institute.id, currentUid, nextPayload);
      onAssignmentsUpdated(saved);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to remove assignment.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAssignSubjectTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const picked = activeTeachersAndStaff.find((s) => s.id === stStaffId);
    const subj = subjectsConfig.items.find((sub) => sub.id === stSubjectId);
    if (!picked || !subj) {
      setFeedback({ type: 'error', text: 'Select both a subject and a teacher.' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const duplicateCheck = assignments.subjectTeachers.some(
        (item) =>
          item.academicYear === stYear &&
          item.department === stDept &&
          item.subjectId === subj.id &&
          item.staffId === picked.id
      );
      if (duplicateCheck) {
        setFeedback({ type: 'error', text: 'This teacher is already mapped to the selected subject.' });
        setSaving(false);
        return;
      }

      const nextItem: SubjectTeacherAssignment = {
        id: `st_${Date.now()}`,
        academicYear: stYear,
        department: stDept,
        subjectId: subj.id,
        subjectCode: subj.code,
        subjectName: subj.name,
        staffId: picked.id,
        staffName: picked.name,
        employeeCode: picked.employeeCode,
      };
      const nextPayload: HrAssignmentsPayload = {
        ...assignments,
        subjectTeachers: [nextItem, ...assignments.subjectTeachers],
      };
      const saved = await saveHrAssignments(institute.id, currentUid, nextPayload);
      onAssignmentsUpdated(saved);
      setFeedback({
        type: 'success',
        text: `Mapped ${picked.name} to teach ${subj.name} (${stDept}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save subject teacher mapping.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveSubjectTeacher = async (id: string) => {
    if (!canEdit) return;
    setSaving(true);
    setFeedback(null);
    try {
      const nextPayload: HrAssignmentsPayload = {
        ...assignments,
        subjectTeachers: assignments.subjectTeachers.filter((item) => item.id !== id),
      };
      const saved = await saveHrAssignments(institute.id, currentUid, nextPayload);
      onAssignmentsUpdated(saved);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to remove subject teacher mapping.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (mode === 'hr-assign') {
    return (
      <div className="space-y-5">
        {feedback && (
          <div
            className={`ip-anim-toast px-4 py-3 rounded-xl border text-xs flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-bold text-slate-900">Subject &amp; Class Teacher Mapping</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Assign responsible class teachers per section and map faculty members to academic subjects.
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 self-start">
            <button
              type="button"
              onClick={() => setAssignTab('class')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                assignTab === 'class'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Class Teachers ({assignments.classTeachers.length})
            </button>
            <button
              type="button"
              onClick={() => setAssignTab('subject')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                assignTab === 'subject'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Subject Teachers ({assignments.subjectTeachers.length})
            </button>
          </div>
        </div>

        {assignTab === 'class' ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <form
              onSubmit={handleAssignClassTeacher}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5 h-fit"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <UserCheck className="w-4 h-4 text-[#2563eb]" />
                <span>Assign Class Teacher</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Year</label>
                  <select
                    value={ctYear}
                    onChange={(e) => setCtYear(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {masterConfig.academicYears.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Department</label>
                  <select
                    value={ctDept}
                    onChange={(e) => setCtDept(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {masterConfig.departments.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Class</label>
                  <select
                    value={ctClass}
                    onChange={(e) => setCtClass(e.target.value)}
                    className="w-full px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {masterConfig.classes.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Shift</label>
                  <select
                    value={ctShift}
                    onChange={(e) => setCtShift(e.target.value)}
                    className="w-full px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {masterConfig.shifts.map((sh) => (
                      <option key={sh} value={sh}>
                        {sh}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Section</label>
                  <select
                    value={ctSection}
                    onChange={(e) => setCtSection(e.target.value)}
                    className="w-full px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {masterConfig.sections.map((sec) => (
                      <option key={sec} value={sec}>
                        {sec}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Teacher / Staff
                </label>
                <select
                  value={ctStaffId}
                  onChange={(e) => setCtStaffId(e.target.value)}
                  required
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Select teacher...</option>
                  {activeTeachersAndStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.designation})
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={!canEdit || saving || activeTeachersAndStaff.length === 0}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save Class Teacher'}</span>
              </button>
            </form>

            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 text-xs font-bold text-slate-900">
                Assigned Class Teachers ({assignments.classTeachers.length})
              </div>
              {assignments.classTeachers.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No class teachers assigned yet.
                </div>
              ) : (
                <>
                  <div className="md:hidden divide-y divide-slate-200">
                    {assignments.classTeachers.map((item) => (
                      <div key={item.id} className="p-3.5 flex items-start justify-between gap-2 text-xs">
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-semibold text-slate-900">
                            {item.className} · {item.shift} · {item.section}
                          </div>
                          <div className="text-[11px] text-slate-600">
                            {item.staffName} <span className="font-mono-num text-slate-400">({item.employeeCode})</span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            <span className="font-mono-num">{item.academicYear}</span> · {item.department}
                          </div>
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleRemoveClassTeacher(item.id)}
                            className="text-rose-600 hover:text-rose-800 p-1.5 shrink-0"
                            aria-label="Remove class teacher"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                          <th className="py-2.5 px-4">Year · Department</th>
                          <th className="py-2.5 px-4">Class · Shift · Section</th>
                          <th className="py-2.5 px-4">Class Teacher</th>
                          <th className="py-2.5 px-4 text-right">Remove</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {assignments.classTeachers.map((item) => (
                          <tr key={item.id} className="hover:bg-slate-50/60">
                            <td className="py-2.5 px-4 text-slate-700">
                              <span className="font-mono-num">{item.academicYear}</span> · {item.department}
                            </td>
                            <td className="py-2.5 px-4 font-semibold text-slate-900">
                              {item.className} · {item.shift} · {item.section}
                            </td>
                            <td className="py-2.5 px-4">
                              <div className="font-semibold text-slate-900">{item.staffName}</div>
                              <div className="text-[11px] font-mono-num text-slate-500">
                                {item.employeeCode}
                              </div>
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              {canEdit && (
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => handleRemoveClassTeacher(item.id)}
                                  className="text-rose-600 hover:text-rose-800 inline-flex items-center"
                                  aria-label="Remove class teacher"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <form
              onSubmit={handleAssignSubjectTeacher}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5 h-fit"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <BookUser className="w-4 h-4 text-[#2563eb]" />
                <span>Assign Subject Teacher</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Year</label>
                  <select
                    value={stYear}
                    onChange={(e) => setStYear(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {masterConfig.academicYears.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Department</label>
                  <select
                    value={stDept}
                    onChange={(e) => setStDept(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {masterConfig.departments.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Subject</label>
                <select
                  value={stSubjectId}
                  onChange={(e) => setStSubjectId(e.target.value)}
                  required
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {subjectsConfig.items.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.code} - {sub.name} ({sub.department})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Faculty / Teacher
                </label>
                <select
                  value={stStaffId}
                  onChange={(e) => setStStaffId(e.target.value)}
                  required
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Select teacher...</option>
                  {activeTeachersAndStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.designation})
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={!canEdit || saving || activeTeachersAndStaff.length === 0}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Map Subject Teacher'}</span>
              </button>
            </form>

            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 text-xs font-bold text-slate-900">
                Mapped Subject Teachers ({assignments.subjectTeachers.length})
              </div>
              {assignments.subjectTeachers.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No subject teachers mapped yet.
                </div>
              ) : (
                <>
                  <div className="md:hidden divide-y divide-slate-200">
                    {assignments.subjectTeachers.map((item) => (
                      <div key={item.id} className="p-3.5 flex items-start justify-between gap-2 text-xs">
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-semibold text-slate-900">
                            <span className="font-mono-num text-slate-500 mr-1.5">{item.subjectCode}</span>
                            {item.subjectName}
                          </div>
                          <div className="text-[11px] text-slate-600">
                            {item.staffName} <span className="font-mono-num text-slate-400">({item.employeeCode})</span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            <span className="font-mono-num">{item.academicYear}</span> · {item.department}
                          </div>
                        </div>
                        {canEdit && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleRemoveSubjectTeacher(item.id)}
                            className="text-rose-600 hover:text-rose-800 p-1.5 shrink-0"
                            aria-label="Remove subject teacher"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                          <th className="py-2.5 px-4">Year · Department</th>
                          <th className="py-2.5 px-4">Subject</th>
                          <th className="py-2.5 px-4">Teacher</th>
                          <th className="py-2.5 px-4 text-right">Remove</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {assignments.subjectTeachers.map((item) => (
                          <tr key={item.id} className="hover:bg-slate-50/60">
                            <td className="py-2.5 px-4 text-slate-700">
                              <span className="font-mono-num">{item.academicYear}</span> · {item.department}
                            </td>
                            <td className="py-2.5 px-4">
                              <span className="font-mono-num text-slate-500 mr-1.5">{item.subjectCode}</span>
                              <span className="font-semibold text-slate-900">{item.subjectName}</span>
                            </td>
                            <td className="py-2.5 px-4">
                              <div className="font-semibold text-slate-900">{item.staffName}</div>
                              <div className="text-[11px] font-mono-num text-slate-500">
                                {item.employeeCode}
                              </div>
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              {canEdit && (
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => handleRemoveSubjectTeacher(item.id)}
                                  className="text-rose-600 hover:text-rose-800 inline-flex items-center"
                                  aria-label="Remove subject teacher"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // hr-staff mode
  return (
    <div className="space-y-5">
      {feedback && (
        <div
          className={`ip-anim-toast px-4 py-3 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Staff Records</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{metrics.total}</div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            Active: {metrics.activeCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Active Teachers</div>
          <div className="text-2xl font-bold text-[#2563eb] mt-1 tabular-nums">
            {metrics.teacherCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Faculty members</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Monthly Gross Payroll</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            ৳{metrics.monthlyPayroll.toLocaleString('en-US')}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Active basic + allowance</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Teacher Mappings</div>
          <div className="text-2xl font-bold text-[#1e3a8a] mt-1 tabular-nums">
            {assignments.classTeachers.length + assignments.subjectTeachers.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {assignments.classTeachers.length} class · {assignments.subjectTeachers.length} subject
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-bold text-slate-900">Staff &amp; Teacher Directory</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Enroll teachers, office staff, and accountants with salary structures synced to Payroll.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredStaff.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Staff / Teacher</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, ID, phone..."
              className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | StaffCategory)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="ALL">All Categories</option>
            <option value="Teacher">Teacher</option>
            <option value="Admin Staff">Admin Staff</option>
            <option value="Accountant">Accountant</option>
            <option value="Support Staff">Support Staff</option>
          </select>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="ALL">All Departments</option>
            {masterConfig.departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'active' | 'inactive')}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="ALL">All Status</option>
            <option value="active">Active Only</option>
            <option value="inactive">Inactive Only</option>
          </select>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredStaff.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Users className="w-7 h-7 text-slate-400 mx-auto" />
            <div className="text-sm font-semibold text-slate-800">No staff members found</div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Add teachers, lecturers, administrative staff, and accountants to track attendance,
              subject mapping, and monthly payroll.
            </p>
            {canEdit && (
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Enroll First Staff Member</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Staff Directory Cards */}
            <div className="md:hidden divide-y divide-slate-200">
              {filteredStaff.map((rec) => (
                <div key={rec.id} className="p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {rec.photoDataUrl ? (
                        <img
                          src={rec.photoDataUrl}
                          alt={rec.name}
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0 bg-white"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-blue-50 border border-blue-200 text-[#1e40af] font-bold text-[11px] flex items-center justify-center shrink-0">
                          {rec.name
                            .trim()
                            .split(/\s+/)
                            .filter(Boolean)
                            .slice(0, 2)
                            .map((p) => p[0])
                            .join('')
                            .toUpperCase() || 'ST'}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">{rec.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {rec.designation} · {rec.department}
                        </div>
                        <div className="text-[11px] font-mono-num text-slate-400">
                          {rec.employeeCode} · {rec.roleCategory}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono-num font-bold text-slate-900">
                        ৳{(rec.basicSalary + rec.allowances).toLocaleString('en-US')}
                      </div>
                      <button
                        type="button"
                        disabled={!canEdit || saving}
                        onClick={() => handleToggleStatus(rec)}
                        className={`text-[11px] font-semibold capitalize ${
                          rec.status === 'active' ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {rec.status}
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="font-mono-num truncate">
                      {rec.phone || '—'} {rec.email ? `· ${rec.email}` : ''}
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openEditModal(rec)}
                        className="inline-flex items-center gap-1 text-[#2563eb] font-semibold shrink-0 px-2 py-1 border border-blue-200 rounded-md"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2.5 px-4">ID &amp; Name</th>
                    <th className="py-2.5 px-4">Role &amp; Designation</th>
                    <th className="py-2.5 px-4">Department</th>
                    <th className="py-2.5 px-4">Contact</th>
                    <th className="py-2.5 px-4 text-right">Monthly Salary</th>
                    <th className="py-2.5 px-4">Status</th>
                    {canEdit && <th className="py-2.5 px-4 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredStaff.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-50/60">
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2.5">
                          {rec.photoDataUrl ? (
                            <img
                              src={rec.photoDataUrl}
                              alt={rec.name}
                              referrerPolicy="no-referrer"
                              className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0 bg-white"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-blue-50 border border-blue-200 text-[#1e40af] font-bold text-[11px] flex items-center justify-center shrink-0">
                              {rec.name
                                .trim()
                                .split(/\s+/)
                                .filter(Boolean)
                                .slice(0, 2)
                                .map((p) => p[0])
                                .join('')
                                .toUpperCase() || 'ST'}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900">{rec.name}</div>
                            <div className="text-[11px] text-slate-500 font-mono-num">
                              {rec.employeeCode} · {rec.qualification || rec.gender}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-800">{rec.designation}</div>
                        <div className="text-[11px] text-slate-500">{rec.roleCategory}</div>
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{rec.department}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-mono-num text-slate-800">{rec.phone || '—'}</div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[160px]">
                          {rec.email || '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num">
                        <div className="font-semibold text-slate-900">
                          ৳{(rec.basicSalary + rec.allowances).toLocaleString('en-US')}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Basic ৳{rec.basicSalary.toLocaleString('en-US')}
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        <button
                          type="button"
                          disabled={!canEdit || saving}
                          onClick={() => handleToggleStatus(rec)}
                          className={`font-semibold capitalize ${
                            rec.status === 'active' ? 'text-emerald-700' : 'text-rose-600'
                          } ${canEdit ? 'hover:underline' : 'cursor-default'}`}
                        >
                          {rec.status}
                        </button>
                      </td>
                      {canEdit && (
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openEditModal(rec)}
                            className="inline-flex items-center gap-1 text-slate-700 hover:text-[#2563eb] font-medium"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Staff Modal */}
      {modalOpen && (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4">
          <div className="ip-anim-modal bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[90dvh] overflow-y-auto shadow-lg">
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
              <h2 className="text-sm font-bold text-slate-900">
                {editingId ? 'Edit Staff Member' : 'Enroll New Teacher / Staff'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveStaff} className="p-4 sm:p-6 space-y-4 text-xs">
              {/* HR Profile Photo Upload (Used for staff & principal avatars across the portal) */}
              <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
                {formState.photoDataUrl ? (
                  <img
                    src={formState.photoDataUrl}
                    alt={formState.name || 'Profile photo'}
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-full object-cover border border-slate-200 bg-white shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-full bg-blue-50 border border-blue-200 text-[#1e40af] font-bold text-base flex items-center justify-center shrink-0">
                    {(formState.name || 'HR')
                      .trim()
                      .split(/\s+/)
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((p) => p[0])
                      .join('')
                      .toUpperCase() || 'HR'}
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="font-bold text-slate-800">
                    {tx('HR Profile Photo', 'HR প্রোফাইল ছবি')}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {tx(
                      'For Principal/Head or Staff avatars across Home, header, and View Profile.',
                      'প্রিন্সিপাল ও স্টাফদের এই ছবি হোম পেজ, উপরের মেনু ও প্রোফাইলে প্রদর্শিত হবে।'
                    )}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg cursor-pointer transition-colors">
                      <Camera className="w-3.5 h-3.5" />
                      <span>
                        {processingPhoto
                          ? tx('Processing...', 'প্রসেস হচ্ছে...')
                          : tx('Choose Photo', 'ছবি নির্বাচন করুন')}
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={!canEdit || processingPhoto || saving}
                        onChange={(e) => void handleStaffPhotoChange(e)}
                        className="sr-only"
                      />
                    </label>
                    {formState.photoDataUrl && (
                      <button
                        type="button"
                        onClick={() => setFormState((prev) => ({ ...prev, photoDataUrl: '' }))}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{tx('Remove', 'মুছুন')}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Employee ID</label>
                  <input
                    type="text"
                    required
                    value={formState.employeeCode}
                    onChange={(e) => setFormState({ ...formState, employeeCode: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={formState.name}
                    onChange={(e) =>
                      setFormState({ ...formState, name: sanitizeNameOnly(e.target.value) })
                    }
                    placeholder="e.g., Maulana Abdur Rahim / Prof. Kamal Uddin"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Category</label>
                  <select
                    value={formState.roleCategory}
                    onChange={(e) => {
                      const cat = e.target.value as StaffCategory;
                      setFormState({
                        ...formState,
                        roleCategory: cat,
                        designation: DESIGNATION_SUGGESTIONS[cat][0] || 'Staff',
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Teacher">Teacher</option>
                    <option value="Admin Staff">Admin Staff</option>
                    <option value="Accountant">Accountant</option>
                    <option value="Support Staff">Support Staff</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Designation</label>
                  <input
                    type="text"
                    list="designation-list"
                    value={formState.designation}
                    onChange={(e) => setFormState({ ...formState, designation: e.target.value })}
                    required
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                  <datalist id="designation-list">
                    {DESIGNATION_SUGGESTIONS[formState.roleCategory].map((d) => (
                      <option key={d} value={d} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Department</label>
                  <select
                    value={formState.department}
                    onChange={(e) => setFormState({ ...formState, department: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {masterConfig.departments.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                    <option value="Administration">Administration</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Phone Number</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={11}
                    value={formState.phone}
                    onChange={(e) =>
                      setFormState({ ...formState, phone: sanitizePhoneInput(e.target.value) })
                    }
                    placeholder="01XXXXXXXXX"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={formState.email}
                    onChange={(e) => setFormState({ ...formState, email: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Gender</label>
                  <select
                    value={formState.gender}
                    onChange={(e) => setFormState({ ...formState, gender: e.target.value as StaffGender })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Joining Date</label>
                  <input
                    type="date"
                    value={formState.joiningDate}
                    onChange={(e) => setFormState({ ...formState, joiningDate: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Academic Qualification
                  </label>
                  <input
                    type="text"
                    value={formState.qualification}
                    onChange={(e) => setFormState({ ...formState, qualification: e.target.value })}
                    placeholder="e.g., M.A., B.Ed / Kamil"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Basic Salary (৳)</label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    min={0}
                    value={formState.basicSalary}
                    onChange={(e) =>
                      setFormState({ ...formState, basicSalary: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Allowances (৳)</label>
                  <input
                    type="text" inputMode="decimal" data-en-num="dec" lang="en"
                    min={0}
                    value={formState.allowances}
                    onChange={(e) =>
                      setFormState({ ...formState, allowances: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Account Status</label>
                  <select
                    value={formState.status}
                    onChange={(e) =>
                      setFormState({ ...formState, status: e.target.value as 'active' | 'inactive' })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50 font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-[#2563eb] hover:bg-[#1d4ed8] text-white rounded-lg font-semibold disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingId ? 'Update Staff' : 'Save Staff'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
