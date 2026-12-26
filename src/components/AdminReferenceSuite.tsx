import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  BookOpen,
  Check,
  ClipboardCheck,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  Link2,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Printer,
  Receipt,
  Save,
  Search,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import { createStaffPortalClaim } from '../services/portalService';
import {
  deletePublicLink,
  getPublicLinkBySlug,
  syncPublicLink,
} from '../services/publicLinkService';
import {
  getAdmissionRecord,
  saveAdmissionApplications,
  saveAdmissionConfig,
} from '../services/utilitiesService';
import type {
  AcademicMasterPayload,
  AdmissionApplication,
  AdmissionClassFeeItem,
  AdmissionConfigPayload,
  AdmissionLinkItem,
  AdmissionSubjectMapItem,
  Institute,
  InstituteMember,
  StaffMemberRecord,
  StudentRecord,
  SubjectsPayload,
  SupportTicketItem,
} from '../types/portal';

export type AdminReferenceMode =
  | 'um-auto-enroll'
  | 'adm-link-manage'
  | 'adm-subject-mapping'
  | 'adm-fee-config'
  | 'adm-exam-marks'
  | 'adm-rep-fund'
  | 'adm-rep-applicant-info'
  | 'adm-rep-register'
  | 'adm-rep-collection'
  | 'adm-rep-subject'
  | 'help-support'
  | 'help-billing'
  | 'help-token';

interface AdminReferenceSuiteProps {
  mode: AdminReferenceMode;
  institute: Institute;
  currentUid: string;
  currentUserLabel: string;
  canManageUsers: boolean;
  canEditAdmission: boolean;
  masterConfig: AcademicMasterPayload;
  subjectsConfig: SubjectsPayload;
  staff: StaffMemberRecord[];
  students: StudentRecord[];
  members: InstituteMember[];
  admissionConfig: AdmissionConfigPayload;
  onAdmissionConfigUpdated: (cfg: AdmissionConfigPayload) => void;
  onNavigate?: (screen: 'adm-admit-student' | 'adm-config' | 'help-subscription' | 'help-token') => void;
}

function exportCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escape = (val: string | number) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function genPassword(prefix = 'ST') {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = `${prefix}-`;
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export const AdminReferenceSuite: React.FC<AdminReferenceSuiteProps> = ({
  mode,
  institute,
  currentUid,
  currentUserLabel,
  canManageUsers,
  canEditAdmission,
  masterConfig,
  subjectsConfig,
  staff,
  students,
  members,
  admissionConfig,
  onAdmissionConfigUpdated,
  onNavigate,
}) => {
  const { lang } = useLanguage();
  const bn = lang === 'bn';
  const activeYear = admissionConfig.academicYear || masterConfig.activeYear || '2026';

  const [admYear, setAdmYear] = useState(activeYear);
  const [applications, setApplications] = useState<AdmissionApplication[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Auto Enroll states
  const [enrollRole, setEnrollRole] = useState<'teacher' | 'accountant' | 'staff'>('teacher');
  const [issuedList, setIssuedList] = useState<
    Array<{ staffId: string; name: string; username: string; password: string; role: string }>
  >([]);

  // Link Manage states
  const [linkTitle, setLinkTitle] = useState('');
  const [linkClass, setLinkClass] = useState('ALL');

  // Subject Mapping states
  const [mapClass, setMapClass] = useState(masterConfig.classes[0] || '');
  const [mapGroup, setMapGroup] = useState(masterConfig.groups[0] || 'Common');
  const [mapSubjects, setMapSubjects] = useState<string[]>(['Bangla', 'English', 'Mathematics']);
  const [mapCustomSubj, setMapCustomSubj] = useState('');
  const [mapFullMarks, setMapFullMarks] = useState(100);
  const [mapPassMarks, setMapPassMarks] = useState(40);

  // Fee Config states
  const [feeDraft, setFeeDraft] = useState<AdmissionClassFeeItem[]>([]);

  // Search / filters
  const [searchTerm, setSearchTerm] = useState('');
  const [classFilter, setClassFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'enrolled' | 'rejected'>('all');

  // Exam marks draft
  const [marksDraft, setMarksDraft] = useState<
    Record<string, { mark: string; feePaid: string; paymentStatus: 'Paid' | 'Unpaid'; paymentRef: string }>
  >({});
  const [defaultPassMark, setDefaultPassMark] = useState(40);

  // Token submit states
  const [tkSubject, setTkSubject] = useState('');
  const [tkCategory, setTkCategory] = useState('Technical Issue');
  const [tkPriority, setTkPriority] = useState<'Normal' | 'High' | 'Urgent'>('Normal');
  const [tkDesc, setTkDesc] = useState('');

  useEffect(() => {
    setFeedback(null);
  }, [mode]);

  // Initialize Fee Config rows from masterConfig.classes
  useEffect(() => {
    if (mode !== 'adm-fee-config') return;
    const saved = admissionConfig.classFees || [];
    const merged = masterConfig.classes.map((cls) => {
      const found = saved.find((f) => f.className === cls);
      return (
        found || {
          className: cls,
          formFee: admissionConfig.applicationFee || 200,
          admissionFee: 2000,
          active: admissionConfig.openClasses.includes(cls),
        }
      );
    });
    setFeeDraft(merged);
  }, [mode, admissionConfig, masterConfig.classes]);

  // Load applications when viewing admission process/report screens
  useEffect(() => {
    const needsApps =
      mode === 'adm-exam-marks' ||
      mode === 'adm-rep-fund' ||
      mode === 'adm-rep-applicant-info' ||
      mode === 'adm-rep-register' ||
      mode === 'adm-rep-collection';
    if (!needsApps) return;
    let cancelled = false;
    setLoadingApps(true);
    getAdmissionRecord(institute.id, admYear)
      .then((docData) => {
        if (cancelled) return;
        const list = docData.applications || [];
        setApplications(list);
        const draft: Record<
          string,
          { mark: string; feePaid: string; paymentStatus: 'Paid' | 'Unpaid'; paymentRef: string }
        > = {};
        list.forEach((a) => {
          draft[a.id] = {
            mark: a.examMark !== undefined ? String(a.examMark) : '',
            feePaid:
              a.feePaid !== undefined
                ? String(a.feePaid)
                : String(admissionConfig.applicationFee || 0),
            paymentStatus: a.paymentStatus || (a.status === 'enrolled' ? 'Paid' : 'Unpaid'),
            paymentRef: a.paymentRef || '',
          };
        });
        setMarksDraft(draft);
      })
      .catch(() => {
        if (!cancelled) setApplications([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingApps(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, institute.id, admYear, admissionConfig.applicationFee]);

  const persistAdmConfig = async (next: AdmissionConfigPayload, okText: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await saveAdmissionConfig(institute.id, currentUid, next);
      onAdmissionConfigUpdated(next);
      setFeedback({ type: 'ok', text: okText });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save configuration.',
      });
    } finally {
      setBusy(false);
    }
  };

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  const activeStaff = useMemo(() => staff.filter((s) => s.status === 'active'), [staff]);
  const activeStudents = useMemo(() => students.filter((s) => s.status === 'active'), [students]);

  const classFeeLookup = (cls: string) => {
    const found = (admissionConfig.classFees || []).find((f) => f.className === cls);
    return found ? found.formFee : admissionConfig.applicationFee || 0;
  };

  // ==================== 1. AUTO ENROLL (USER MANAGEMENT) ====================
  if (mode === 'um-auto-enroll') {
    const handleIssueSingle = async (st: StaffMemberRecord) => {
      if (!canManageUsers) return;
      const username = `${institute.code.toLowerCase()}_${st.employeeCode
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')}`;
      const password = genPassword('ST');
      setBusy(true);
      setFeedback(null);
      try {
        await createStaffPortalClaim(institute, currentUid, username, password, enrollRole);
        setIssuedList((prev) => [
          { staffId: st.id, name: st.name, username, password, role: enrollRole },
          ...prev.filter((x) => x.staffId !== st.id),
        ]);
        setFeedback({
          type: 'ok',
          text: bn
            ? `${st.name}-এর জন্য পোর্টাল লগইন তৈরি হয়েছে (${username})।`
            : `Portal credential issued for ${st.name} (${username}).`,
        });
      } catch (err) {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Unable to issue credential.',
        });
      } finally {
        setBusy(false);
      }
    };

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {bn ? 'অটো এনরোল (দ্রুত ইউজার ক্রেডেনশিয়াল)' : 'Auto Enroll — Quick Staff Portal Credentials'}
              </h2>
              <p className="text-xs text-slate-500">
                {bn
                  ? 'সক্রিয় শিক্ষক ও স্টাফদের এমপ্লয়ি কোড অনুযায়ী এক ক্লিকে পোর্টাল লগইন তৈরি করুন'
                  : 'Generate instant portal usernames and temporary passwords for active staff'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <select
              value={enrollRole}
              onChange={(e) => setEnrollRole(e.target.value as 'teacher' | 'accountant' | 'staff')}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white flex-1 sm:flex-none"
            >
              <option value="teacher">{bn ? 'রোল: শিক্ষক (Teacher)' : 'Role: Teacher'}</option>
              <option value="accountant">{bn ? 'রোল: হিসাবরক্ষক (Accountant)' : 'Role: Accountant'}</option>
              <option value="staff">{bn ? 'রোল: অফিস স্টাফ (Staff)' : 'Role: Office Staff'}</option>
            </select>
            {issuedList.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  exportCsv(
                    `issued-credentials-${institute.code}.csv`,
                    ['Staff Name', 'Role', 'Username', 'Temporary Password'],
                    issuedList.map((i) => [i.name, i.role, i.username, i.password])
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8]"
              >
                <Download className="w-3.5 h-3.5" />
                CSV ({issuedList.length})
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="bg-white rounded-xl border border-slate-200 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500">{bn ? 'সক্রিয় স্টাফ' : 'Active Staff'}</div>
            <div className="text-xl font-bold text-slate-900 tabular-nums mt-1">{activeStaff.length}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500">{bn ? 'নিবন্ধিত মেম্বার' : 'Portal Members'}</div>
            <div className="text-xl font-bold text-[#1e40af] tabular-nums mt-1">{members.length}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3.5 col-span-2 sm:col-span-1">
            <div className="text-[11px] font-semibold text-slate-500">{bn ? 'এই সেশনে তৈরি' : 'Issued Now'}</div>
            <div className="text-xl font-bold text-emerald-700 tabular-nums mt-1">{issuedList.length}</div>
          </div>
        </div>

        {feedback && (
          <div
            className={`ip-anim-toast px-4 py-2.5 rounded-lg text-xs font-medium border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          {activeStaff.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {bn ? 'কোনো সক্রিয় শিক্ষক বা স্টাফ নেই।' : 'No active staff members found.'}
            </div>
          ) : (
            <>
              <div className="md:hidden divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                {activeStaff.map((st) => {
                  const issued = issuedList.find((x) => x.staffId === st.id);
                  const suggestedUser = `${institute.code.toLowerCase()}_${st.employeeCode
                    .toLowerCase()
                    .replace(/[^a-z0-9]/g, '')}`;
                  return (
                    <div key={st.id} className="p-3.5 space-y-2 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900">{st.name}</div>
                          <div className="text-[11px] text-slate-500">{st.designation} · {st.employeeCode}</div>
                        </div>
                        <button
                          type="button"
                          disabled={!canManageUsers || busy}
                          onClick={() => handleIssueSingle(st)}
                          className="px-3 py-1.5 text-[11px] font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8] disabled:opacity-50 shrink-0"
                        >
                          {issued
                            ? bn ? 'পুনরায় তৈরি' : 'Re-issue'
                            : bn ? 'এনরোল করুন' : 'Issue Login'}
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono text-[#1d4ed8] break-all">{suggestedUser}</span>
                        {issued && (
                          <div className="inline-flex items-center gap-1.5 font-mono bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded">
                            <span>{issued.password}</span>
                            <button
                              type="button"
                              onClick={() =>
                                copyText(st.id, `Username: ${issued.username}\nPassword: ${issued.password}`)
                              }
                              title="Copy"
                            >
                              {copiedId === st.id ? (
                                <Check className="w-3 h-3 text-emerald-700" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#eff6ff] text-[#1e40af] border-b border-slate-200">
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'নাম ও পদবি' : 'Staff & Designation'}</th>
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'কোড' : 'Code'}</th>
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'প্রস্তাবিত ইউজারনেম' : 'Auto Username'}</th>
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'তৈরিকৃত পাসওয়ার্ড' : 'Issued Password'}</th>
                      <th className="px-3 py-2 text-right font-bold">{bn ? 'অ্যাকশন' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeStaff.map((st) => {
                      const issued = issuedList.find((x) => x.staffId === st.id);
                      const suggestedUser = `${institute.code.toLowerCase()}_${st.employeeCode
                        .toLowerCase()
                        .replace(/[^a-z0-9]/g, '')}`;
                      return (
                        <tr key={st.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2">
                            <div className="font-semibold text-slate-900">{st.name}</div>
                            <div className="text-[11px] text-slate-500">{st.designation}</div>
                          </td>
                          <td className="px-3 py-2 tabular-nums">{st.employeeCode}</td>
                          <td className="px-3 py-2 font-mono text-[11px] text-[#1d4ed8]">{suggestedUser}</td>
                          <td className="px-3 py-2">
                            {issued ? (
                              <div className="inline-flex items-center gap-1.5 font-mono text-[11px] bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded">
                                <span>{issued.password}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    copyText(st.id, `Username: ${issued.username}\nPassword: ${issued.password}`)
                                  }
                                  title="Copy"
                                >
                                  {copiedId === st.id ? (
                                    <Check className="w-3 h-3 text-emerald-700" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              disabled={!canManageUsers || busy}
                              onClick={() => handleIssueSingle(st)}
                              className="px-3 py-1 text-[11px] font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                            >
                              {issued
                                ? bn ? 'পুনরায় তৈরি' : 'Re-issue'
                                : bn ? 'এনরোল করুন' : 'Issue Login'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // ==================== 2. ADMISSION LINK MANAGE ====================
  if (mode === 'adm-link-manage') {
    const links = admissionConfig.links || [];
    const baseUrl =
      typeof window !== 'undefined' ? window.location.origin : 'https://portal.institute.edu';

    const syncAdmLink = (item: AdmissionLinkItem) =>
      syncPublicLink({
        slug: item.slug,
        kind: 'admission',
        instituteId: institute.id,
        instituteName: institute.name,
        instituteNameBn: institute.nameBn,
        instituteCode: institute.code,
        instituteLogoDataUrl: institute.logoDataUrl,
        title: item.title,
        description: admissionConfig.notice,
        academicYear: item.academicYear,
        targetClass: item.targetClass,
        applicationFee: admissionConfig.applicationFee,
        availableClasses: admissionConfig.openClasses.length
          ? admissionConfig.openClasses
          : masterConfig.classes,
        departments: masterConfig.departments,
        shifts: masterConfig.shifts,
        groups: masterConfig.groups,
        active: item.active && admissionConfig.admissionOpen,
        updatedByUid: currentUid,
      });

    // Auto-sync any previously created admission links if not yet published to /publicLinks
    if (canEditAdmission && links.length > 0) {
      links.forEach((l) => {
        void getPublicLinkBySlug(l.slug)
          .then((existing) => {
            if (!existing) return syncAdmLink(l);
            return undefined;
          })
          .catch(() => undefined);
      });
    }

    const handleAddLink = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!canEditAdmission || !linkTitle.trim()) return;
      const slug = `${institute.code.toLowerCase()}-${admYear}-${linkClass
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36).slice(-3)}`;
      const item: AdmissionLinkItem = {
        id: `al_${Date.now().toString(36)}`,
        title: linkTitle.trim(),
        slug,
        academicYear: admYear,
        targetClass: linkClass,
        active: true,
        createdDate: new Date().toISOString().slice(0, 10),
      };
      await persistAdmConfig(
        { ...admissionConfig, links: [item, ...links] },
        bn ? 'ভর্তি লিংক তৈরি হয়েছে।' : 'Admission link created.'
      );
      await syncAdmLink(item).catch(() => undefined);
      setLinkTitle('');
    };

    const toggleLink = async (id: string) => {
      if (!canEditAdmission) return;
      const updatedLinks = links.map((l) => (l.id === id ? { ...l, active: !l.active } : l));
      const toggled = updatedLinks.find((l) => l.id === id);
      await persistAdmConfig(
        {
          ...admissionConfig,
          links: updatedLinks,
        },
        bn ? 'লিংক স্ট্যাটাস আপডেট হয়েছে।' : 'Link status updated.'
      );
      if (toggled) {
        await syncAdmLink(toggled).catch(() => undefined);
      }
    };

    const deleteLink = async (id: string) => {
      if (!canEditAdmission) return;
      const removed = links.find((l) => l.id === id);
      await persistAdmConfig(
        { ...admissionConfig, links: links.filter((l) => l.id !== id) },
        bn ? 'লিংক মুছে ফেলা হয়েছে।' : 'Admission link deleted.'
      );
      if (removed) {
        await deletePublicLink(removed.slug).catch(() => undefined);
      }
    };

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
              <Link2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {bn ? 'অনলাইন ভর্তি লিংক ব্যবস্থাপনা' : 'Online Admission Link Management'}
              </h2>
              <p className="text-xs text-slate-500">
                {bn
                  ? 'শ্রেণি বা ক্যাম্পেইনভিত্তিক ভর্তি ফর্ম লিংক তৈরি ও কপি করুন'
                  : 'Create, toggle, and share admission portal links by academic year and class'}
              </p>
            </div>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('adm-config')}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              {bn ? 'ভর্তি কনফিগার' : 'Admission Config'}
            </button>
          )}
        </div>

        {feedback && (
          <div
            className={`ip-anim-toast px-4 py-2.5 rounded-lg text-xs font-medium border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <form
          onSubmit={handleAddLink}
          className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {bn ? 'ক্যাম্পেইন / লিংক শিরোনাম' : 'Link Title'}
            </label>
            <input
              type="text"
              required
              value={linkTitle}
              onChange={(e) => setLinkTitle(e.target.value)}
              placeholder={`e.g., Admission ${admYear} — General`}
              className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {bn ? 'শ্রেণি' : 'Target Class'}
            </label>
            <select
              value={linkClass}
              onChange={(e) => setLinkClass(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="ALL">{bn ? 'সকল উন্মুক্ত শ্রেণি' : 'All Open Classes'}</option>
              {masterConfig.classes.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={!canEditAdmission || busy}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8] disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            {bn ? 'লিংক তৈরি' : 'Create Link'}
          </button>
        </form>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          {links.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {bn ? 'এখনো কোনো ভর্তি লিংক তৈরি করা হয়নি।' : 'No admission links created yet.'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {links.map((l) => {
                const fullUrl = `${baseUrl}/?admission=${encodeURIComponent(l.slug)}`;
                return (
                  <div
                    key={l.id}
                    className="border border-slate-200 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 w-full sm:flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-xs text-slate-900">{l.title}</span>
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${
                            l.active
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-500 border border-slate-200'
                          }`}
                        >
                          {l.active ? 'ACTIVE' : 'PAUSED'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-[#2563eb] break-all sm:truncate mt-0.5">{fullUrl}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {l.academicYear} · {l.targetClass} · {l.createdDate}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => copyText(l.id, fullUrl)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8]"
                      >
                        {copiedId === l.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedId === l.id ? (bn ? 'কপি হয়েছে' : 'Copied') : (bn ? 'কপি' : 'Copy')}
                      </button>
                      {canEditAdmission && (
                        <>
                          <button
                            type="button"
                            onClick={() => toggleLink(l.id)}
                            className="px-2.5 py-1 text-[11px] font-semibold rounded border border-slate-200 text-slate-700 hover:bg-slate-50"
                          >
                            {l.active ? (bn ? 'বন্ধ' : 'Pause') : (bn ? 'চালু' : 'Activate')}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteLink(l.id)}
                            className="p-1 text-red-600 hover:bg-red-50 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== 3. ADMISSION SUBJECT MAPPING ====================
  if (mode === 'adm-subject-mapping') {
    const mappings = admissionConfig.subjectMappings || [];
    const availableSubjects = Array.from(
      new Set([
        'Bangla',
        'English',
        'Mathematics',
        'General Knowledge',
        'Science',
        'ICT',
        ...subjectsConfig.items.filter((s) => s.active).map((s) => s.name),
      ])
    );

    const toggleSubj = (name: string) =>
      setMapSubjects((prev) =>
        prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
      );

    const handleSaveMapping = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!canEditAdmission || !mapClass || mapSubjects.length === 0) return;
      const item: AdmissionSubjectMapItem = {
        id: `asm_${Date.now().toString(36)}`,
        className: mapClass,
        group: mapGroup,
        subjects: mapSubjects,
        fullMarks: mapFullMarks,
        passMarks: mapPassMarks,
      };
      const filtered = mappings.filter(
        (m) => !(m.className === mapClass && m.group === mapGroup)
      );
      await persistAdmConfig(
        { ...admissionConfig, subjectMappings: [item, ...filtered] },
        bn ? 'ভর্তি পরীক্ষার বিষয় ম্যাপিং সংরক্ষিত হয়েছে।' : 'Admission subject mapping saved.'
      );
    };

    const handleDeleteMapping = async (id: string) => {
      if (!canEditAdmission) return;
      await persistAdmConfig(
        { ...admissionConfig, subjectMappings: mappings.filter((m) => m.id !== id) },
        bn ? 'ম্যাপিং মুছে ফেলা হয়েছে।' : 'Mapping removed.'
      );
    };

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {bn ? 'ভর্তি পরীক্ষার বিষয় ম্যাপিং' : 'Admission Subject Mapping'}
            </h2>
            <p className="text-xs text-slate-500">
              {bn
                ? 'শ্রেণি ও গ্রুপ অনুযায়ী ভর্তি পরীক্ষার বিষয়, পূর্ণমান ও পাস নম্বর নির্ধারণ করুন'
                : 'Map admission test subjects, full marks, and pass marks per class & group'}
            </p>
          </div>
        </div>

        {feedback && (
          <div
            className={`ip-anim-toast px-4 py-2.5 rounded-lg text-xs font-medium border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <form onSubmit={handleSaveMapping} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'শ্রেণি' : 'Class'}
              </label>
              <select
                value={mapClass}
                onChange={(e) => setMapClass(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {masterConfig.classes.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'গ্রুপ' : 'Group'}
              </label>
              <select
                value={mapGroup}
                onChange={(e) => setMapGroup(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {masterConfig.groups.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'পূর্ণমান' : 'Full Marks'}
              </label>
              <input
                type="text" inputMode="decimal" data-en-num="dec" lang="en"
                min={10}
                value={mapFullMarks}
                onChange={(e) => setMapFullMarks(Number(e.target.value) || 100)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'পাস নম্বর' : 'Pass Marks'}
              </label>
              <input
                type="text" inputMode="decimal" data-en-num="dec" lang="en"
                min={0}
                value={mapPassMarks}
                onChange={(e) => setMapPassMarks(Number(e.target.value) || 33)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1.5">
              {bn ? 'বিষয়সমূহ নির্বাচন করুন' : 'Select Subjects'} ({mapSubjects.length})
            </label>
            <div className="flex flex-wrap gap-1.5">
              {availableSubjects.map((subj) => {
                const active = mapSubjects.includes(subj);
                return (
                  <button
                    key={subj}
                    type="button"
                    onClick={() => toggleSubj(subj)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md border ${
                      active
                        ? 'bg-[#2563eb] text-white border-[#2563eb]'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-[#eff6ff]'
                    }`}
                  >
                    {subj}
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2 mt-2 max-w-full sm:max-w-xs">
              <input
                type="text"
                value={mapCustomSubj}
                onChange={(e) => setMapCustomSubj(e.target.value)}
                placeholder={bn ? 'অন্য বিষয় যোগ করুন...' : 'Add custom subject...'}
                className="flex-1 min-w-0 px-2.5 py-1 text-xs border border-slate-200 rounded-lg"
              />
              <button
                type="button"
                onClick={() => {
                  const s = mapCustomSubj.trim();
                  if (s && !mapSubjects.includes(s)) setMapSubjects((p) => [...p, s]);
                  setMapCustomSubj('');
                }}
                className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-slate-200 hover:bg-slate-50 shrink-0"
              >
                +
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={!canEditAdmission || busy || mapSubjects.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8] disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {bn ? 'ম্যাপিং সংরক্ষণ' : 'Save Mapping'}
          </button>
        </form>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <h3 className="text-sm font-bold text-slate-900 mb-3">
            {bn ? 'সংরক্ষিত ম্যাপিং' : 'Configured Mappings'} ({mappings.length})
          </h3>
          {mappings.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              {bn ? 'এখনো কোনো বিষয় ম্যাপিং করা হয়নি।' : 'No subject mappings configured yet.'}
            </div>
          ) : (
            <>
              <div className="md:hidden divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                {mappings.map((m) => (
                  <div key={m.id} className="p-3.5 flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0 space-y-1">
                      <div className="font-bold text-slate-900">
                        {m.className} · <span className="font-normal text-slate-600">{m.group}</span>
                      </div>
                      <div className="text-[11px] text-slate-700">{m.subjects.join(', ')}</div>
                      <div className="text-[11px] font-semibold tabular-nums text-[#1e40af]">
                        {bn ? 'পূর্ণ / পাস' : 'Full / Pass'}: {m.fullMarks} / {m.passMarks}
                      </div>
                    </div>
                    {canEditAdmission && (
                      <button
                        type="button"
                        onClick={() => handleDeleteMapping(m.id)}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#eff6ff] text-[#1e40af] border-b border-slate-200">
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'শ্রেণি' : 'Class'}</th>
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'গ্রুপ' : 'Group'}</th>
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'বিষয়সমূহ' : 'Subjects'}</th>
                      <th className="px-3 py-2 text-right font-bold">{bn ? 'পূর্ণ / পাস' : 'Full / Pass'}</th>
                      <th className="px-3 py-2 text-right"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {mappings.map((m) => (
                      <tr key={m.id}>
                        <td className="px-3 py-2 font-bold text-slate-900">{m.className}</td>
                        <td className="px-3 py-2 text-slate-600">{m.group}</td>
                        <td className="px-3 py-2 text-slate-700">{m.subjects.join(', ')}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-semibold">
                          {m.fullMarks} / {m.passMarks}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {canEditAdmission && (
                            <button
                              type="button"
                              onClick={() => handleDeleteMapping(m.id)}
                              className="p-1 text-red-600 hover:bg-red-50 rounded"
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
    );
  }

  // ==================== 4. ADMISSION FEE CONFIG ====================
  if (mode === 'adm-fee-config') {
    const handleSaveFees = async () => {
      if (!canEditAdmission) return;
      await persistAdmConfig(
        { ...admissionConfig, classFees: feeDraft },
        bn ? 'শ্রেণিভিত্তিক ভর্তি ফি সংরক্ষিত হয়েছে।' : 'Class-wise admission fees saved.'
      );
    };

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
              <Banknote className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {bn ? 'ভর্তি ফি কনফিগারেশন' : 'Admission Fee Configuration'}
              </h2>
              <p className="text-xs text-slate-500">
                {bn
                  ? 'প্রতিটি শ্রেণির আবেদন ফর্ম ফি ও চূড়ান্ত ভর্তি ফি নির্ধারণ করুন'
                  : 'Configure class-wise application form fee and enrollment fee'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={!canEditAdmission || busy}
            onClick={handleSaveFees}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8] disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {bn ? 'সংরক্ষণ করুন' : 'Save Fee Config'}
          </button>
        </div>

        {feedback && (
          <div
            className={`ip-anim-toast px-4 py-2.5 rounded-lg text-xs font-medium border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="md:hidden divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
            {feeDraft.map((row, idx) => (
              <div key={row.className} className="p-3.5 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">{row.className}</span>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={row.active}
                      onChange={(e) =>
                        setFeeDraft((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, active: e.target.checked } : r))
                        )
                      }
                      className="w-4 h-4 accent-[#2563eb]"
                    />
                    <span>{bn ? 'চালু' : 'Active'}</span>
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                      {bn ? 'ফর্ম ফি (৳)' : 'Form Fee (BDT)'}
                    </label>
                    <input
                      type="text" inputMode="decimal" data-en-num="dec" lang="en"
                      min={0}
                      value={row.formFee}
                      onChange={(e) =>
                        setFeeDraft((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, formFee: Math.max(0, Number(e.target.value) || 0) } : r
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                      {bn ? 'ভর্তি ফি (৳)' : 'Admission Fee (BDT)'}
                    </label>
                    <input
                      type="text" inputMode="decimal" data-en-num="dec" lang="en"
                      min={0}
                      value={row.admissionFee}
                      onChange={(e) =>
                        setFeeDraft((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? { ...r, admissionFee: Math.max(0, Number(e.target.value) || 0) }
                              : r
                          )
                        )
                      }
                      className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg tabular-nums"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[#eff6ff] text-[#1e40af] border-b border-slate-200">
                  <th className="px-3 py-2 text-left font-bold">{bn ? 'শ্রেণি' : 'Class'}</th>
                  <th className="px-3 py-2 text-left font-bold">{bn ? 'ফর্ম ফি (৳)' : 'Form Fee (BDT)'}</th>
                  <th className="px-3 py-2 text-left font-bold">{bn ? 'ভর্তি ফি (৳)' : 'Admission Fee (BDT)'}</th>
                  <th className="px-3 py-2 text-center font-bold">{bn ? 'চালু' : 'Active'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {feeDraft.map((row, idx) => (
                  <tr key={row.className}>
                    <td className="px-3 py-2 font-bold text-slate-900">{row.className}</td>
                    <td className="px-3 py-2">
                      <input
                        type="text" inputMode="decimal" data-en-num="dec" lang="en"
                        min={0}
                        value={row.formFee}
                        onChange={(e) =>
                          setFeeDraft((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, formFee: Math.max(0, Number(e.target.value) || 0) } : r
                            )
                          )
                        }
                        className="w-32 px-2.5 py-1 border border-slate-200 rounded-lg tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text" inputMode="decimal" data-en-num="dec" lang="en"
                        min={0}
                        value={row.admissionFee}
                        onChange={(e) =>
                          setFeeDraft((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? { ...r, admissionFee: Math.max(0, Number(e.target.value) || 0) }
                                : r
                            )
                          )
                        }
                        className="w-32 px-2.5 py-1 border border-slate-200 rounded-lg tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={row.active}
                        onChange={(e) =>
                          setFeeDraft((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, active: e.target.checked } : r))
                          )
                        }
                        className="w-4 h-4 accent-[#2563eb]"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // ==================== 5. ADMISSION EXAM MARKS ====================
  if (mode === 'adm-exam-marks') {
    const subjectMappings = admissionConfig.subjectMappings || [];
    const findSubjectMapping = (cls: string, grp?: string): AdmissionSubjectMapItem | undefined => {
      if (grp) {
        const exact = subjectMappings.find((m) => m.className === cls && m.group === grp);
        if (exact) return exact;
      }
      return subjectMappings.find((m) => m.className === cls);
    };

    const filtered = applications.filter((a) => classFilter === 'ALL' || a.className === classFilter);
    const activeClassMapping = classFilter !== 'ALL' ? findSubjectMapping(classFilter) : undefined;

    const handleSaveMarks = async () => {
      if (!canEditAdmission) return;
      const updated = applications.map((a) => {
        const d = marksDraft[a.id];
        if (!d) return a;
        const parsedMark = d.mark.trim() === '' ? undefined : Number(d.mark);
        const subMap = findSubjectMapping(a.className, a.group);
        const effectivePassMark = subMap?.passMarks ?? defaultPassMark;
        const examResult: 'Passed' | 'Failed' | 'Pending' =
          parsedMark === undefined || Number.isNaN(parsedMark)
            ? 'Pending'
            : parsedMark >= effectivePassMark
              ? 'Passed'
              : 'Failed';
        return {
          ...a,
          ...(parsedMark !== undefined && !Number.isNaN(parsedMark) ? { examMark: parsedMark } : {}),
          examResult,
          feePaid: Number(d.feePaid) || 0,
          paymentStatus: d.paymentStatus,
          paymentRef: d.paymentRef.trim(),
        };
      });
      setBusy(true);
      setFeedback(null);
      try {
        await saveAdmissionApplications(institute.id, currentUid, admYear, updated);
        setApplications(updated);
        setFeedback({
          type: 'ok',
          text: bn ? 'ভর্তি পরীক্ষার নম্বর ও পেমেন্ট তথ্য সংরক্ষিত হয়েছে।' : 'Admission marks & payment details saved.',
        });
      } catch (err) {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Failed to save marks.',
        });
      } finally {
        setBusy(false);
      }
    };

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {bn ? 'ভর্তি পরীক্ষার নম্বর এন্ট্রি' : 'Admission Exam Marks Entry'}
              </h2>
              <p className="text-xs text-slate-500">
                {bn
                  ? 'আবেদনকারীদের ভর্তি পরীক্ষার নম্বর, পাস/ফেল ও ফর্ম ফি পেমেন্ট আপডেট করুন'
                  : 'Enter applicant admission test scores and update payment confirmation'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <select
              value={admYear}
              onChange={(e) => setAdmYear(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              {masterConfig.academicYears.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            <select
              value={classFilter}
              onChange={(e) => {
                const nextCls = e.target.value;
                setClassFilter(nextCls);
                if (nextCls !== 'ALL') {
                  const mapped = findSubjectMapping(nextCls);
                  if (mapped) setDefaultPassMark(mapped.passMarks);
                }
              }}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="ALL">{bn ? 'সকল শ্রেণি' : 'All Classes'}</option>
              {masterConfig.classes.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <input
              type="text" inputMode="decimal" data-en-num="dec" lang="en"
              min={0}
              value={defaultPassMark}
              onChange={(e) => setDefaultPassMark(Number(e.target.value) || 0)}
              className="w-20 px-2 py-1.5 text-xs border border-slate-200 rounded-lg tabular-nums"
              title={bn ? 'ডিফল্ট পাস নম্বর (ম্যাপিং না থাকলে প্রযোজ্য)' : 'Fallback pass mark when no subject mapping exists'}
            />
            <button
              type="button"
              disabled={!canEditAdmission || busy || applications.length === 0}
              onClick={handleSaveMarks}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8] disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {bn ? 'সংরক্ষণ' : 'Save All'}
            </button>
          </div>
        </div>

        {activeClassMapping && (
          <div className="bg-blue-50/70 border border-blue-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-blue-900">
            <div>
              <span className="font-semibold">
                {bn ? `${classFilter} ভর্তি পরীক্ষার বিষয়সমূহ:` : `${classFilter} Admission Test Subjects:`}
              </span>{' '}
              <span>{activeClassMapping.subjects.join(', ')}</span>
            </div>
            <div className="font-mono-num text-[11px] font-semibold">
              {bn ? 'পূর্ণমান' : 'Full'}: {activeClassMapping.fullMarks} · {bn ? 'পাস নম্বর' : 'Pass'}: {activeClassMapping.passMarks}
            </div>
          </div>
        )}

        {feedback && (
          <div
            className={`ip-anim-toast px-4 py-2.5 rounded-lg text-xs font-medium border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          {loadingApps ? (
            <div className="py-10 text-center text-xs text-slate-500">Loading...</div>
          ) : filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {bn ? 'কোনো আবেদনকারী পাওয়া যায়নি।' : 'No applicants found for this year/class.'}
            </div>
          ) : (
            <>
              <div className="md:hidden divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                {filtered.map((a) => {
                  const d = marksDraft[a.id] || {
                    mark: '',
                    feePaid: String(classFeeLookup(a.className)),
                    paymentStatus: 'Unpaid' as const,
                    paymentRef: '',
                  };
                  const subMap = findSubjectMapping(a.className, a.group);
                  const effectiveFullMark = subMap?.fullMarks ?? 100;
                  const effectivePassMark = subMap?.passMarks ?? defaultPassMark;
                  const num = d.mark.trim() === '' ? null : Number(d.mark);
                  const res =
                    num === null || Number.isNaN(num)
                      ? 'Pending'
                      : num >= effectivePassMark
                        ? 'Passed'
                        : 'Failed';
                  return (
                    <div key={a.id} className="p-3.5 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900">{a.studentName}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {a.trackingId} · {a.className}{a.group && a.group !== 'Common' ? ` (${a.group})` : ''}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 text-[10px] font-bold rounded shrink-0 ${
                            res === 'Passed'
                              ? 'bg-emerald-50 text-emerald-700'
                              : res === 'Failed'
                                ? 'bg-red-50 text-red-700'
                                : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {res}
                        </span>
                      </div>
                      {subMap && (
                        <div className="text-[10px] text-slate-500">
                          {subMap.subjects.join(', ')} · Pass {subMap.passMarks}/{subMap.fullMarks}
                        </div>
                      )}
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                            {bn ? 'নম্বর' : 'Mark'}
                          </label>
                          <input
                            type="text" inputMode="decimal" data-en-num="dec" lang="en"
                            min={0}
                            max={effectiveFullMark}
                            value={d.mark}
                            onChange={(e) =>
                              setMarksDraft((p) => ({ ...p, [a.id]: { ...d, mark: e.target.value } }))
                            }
                            placeholder={`0-${effectiveFullMark}`}
                            className="w-full px-2 py-1 border border-slate-200 rounded tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                            {bn ? 'পেমেন্ট' : 'Payment'}
                          </label>
                          <select
                            value={d.paymentStatus}
                            onChange={(e) =>
                              setMarksDraft((p) => ({
                                ...p,
                                [a.id]: { ...d, paymentStatus: e.target.value as 'Paid' | 'Unpaid' },
                              }))
                            }
                            className="w-full px-2 py-1 border border-slate-200 rounded bg-white text-[11px]"
                          >
                            <option value="Unpaid">Unpaid</option>
                            <option value="Paid">Paid</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                            Trx Ref
                          </label>
                          <input
                            type="text"
                            value={d.paymentRef}
                            onChange={(e) =>
                              setMarksDraft((p) => ({ ...p, [a.id]: { ...d, paymentRef: e.target.value } }))
                            }
                            placeholder="TrxID"
                            className="w-full px-2 py-1 border border-slate-200 rounded font-mono text-[11px]"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#eff6ff] text-[#1e40af] border-b border-slate-200">
                      <th className="px-3 py-2 text-left font-bold">Tracking ID</th>
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'আবেদনকারী' : 'Applicant'}</th>
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'শ্রেণি ও বিষয়' : 'Class & Subjects'}</th>
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'নম্বর' : 'Mark'}</th>
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'ফলাফল' : 'Result'}</th>
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'ফি পেমেন্ট' : 'Payment'}</th>
                      <th className="px-3 py-2 text-left font-bold">Trx Ref</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map((a) => {
                      const d = marksDraft[a.id] || {
                        mark: '',
                        feePaid: String(classFeeLookup(a.className)),
                        paymentStatus: 'Unpaid' as const,
                        paymentRef: '',
                      };
                      const subMap = findSubjectMapping(a.className, a.group);
                      const effectiveFullMark = subMap?.fullMarks ?? 100;
                      const effectivePassMark = subMap?.passMarks ?? defaultPassMark;
                      const num = d.mark.trim() === '' ? null : Number(d.mark);
                      const res =
                        num === null || Number.isNaN(num)
                          ? 'Pending'
                          : num >= effectivePassMark
                            ? 'Passed'
                            : 'Failed';
                      return (
                        <tr key={a.id}>
                          <td className="px-3 py-2 font-mono text-[11px]">{a.trackingId}</td>
                          <td className="px-3 py-2 font-semibold text-slate-900">{a.studentName}</td>
                          <td className="px-3 py-2">
                            <div className="font-medium text-slate-800">
                              {a.className}
                              {a.group && a.group !== 'Common' ? ` (${a.group})` : ''}
                            </div>
                            {subMap && (
                              <div className="text-[10px] text-slate-500 mt-0.5 max-w-[220px] truncate" title={subMap.subjects.join(', ')}>
                                {subMap.subjects.join(', ')} · Pass {subMap.passMarks}/{subMap.fullMarks}
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="text" inputMode="decimal" data-en-num="dec" lang="en"
                              min={0}
                              max={effectiveFullMark}
                              value={d.mark}
                              onChange={(e) =>
                                setMarksDraft((p) => ({ ...p, [a.id]: { ...d, mark: e.target.value } }))
                              }
                              placeholder={`0-${effectiveFullMark}`}
                              className="w-20 px-2 py-1 border border-slate-200 rounded tabular-nums"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`px-2 py-0.5 text-[10px] font-bold rounded ${
                                res === 'Passed'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : res === 'Failed'
                                    ? 'bg-red-50 text-red-700'
                                    : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {res}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <select
                              value={d.paymentStatus}
                              onChange={(e) =>
                                setMarksDraft((p) => ({
                                  ...p,
                                  [a.id]: { ...d, paymentStatus: e.target.value as 'Paid' | 'Unpaid' },
                                }))
                              }
                              className="px-2 py-1 border border-slate-200 rounded bg-white text-[11px]"
                            >
                              <option value="Unpaid">Unpaid</option>
                              <option value="Paid">Paid</option>
                            </select>
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="text"
                              value={d.paymentRef}
                              onChange={(e) =>
                                setMarksDraft((p) => ({ ...p, [a.id]: { ...d, paymentRef: e.target.value } }))
                              }
                              placeholder="TrxID"
                              className="w-28 px-2 py-1 border border-slate-200 rounded font-mono text-[11px]"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // ==================== 6. FUND WISE REPORT ====================
  if (mode === 'adm-rep-fund') {
    const byClass = masterConfig.classes
      .map((cls) => {
        const list = applications.filter((a) => a.className === cls);
        const fee = classFeeLookup(cls);
        const paidList = list.filter((a) => a.paymentStatus === 'Paid' || a.status === 'enrolled');
        const collected = paidList.reduce((s, a) => s + (a.feePaid ?? fee), 0);
        const expected = list.length * fee;
        return { cls, total: list.length, paid: paidList.length, expected, collected };
      })
      .filter((r) => r.total > 0);

    const grandExpected = byClass.reduce((s, r) => s + r.expected, 0);
    const grandCollected = byClass.reduce((s, r) => s + r.collected, 0);

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {bn ? 'ভর্তি ফান্ড ভিত্তিক রিপোর্ট' : 'Online Admission — Fund Wise Report'}
              </h2>
              <p className="text-xs text-slate-500">
                {bn ? 'শ্রেণি অনুযায়ী ভর্তি আবেদন ফর্ম ফি আদায়ের সারসংক্ষেপ' : 'Class-wise expected vs collected admission application fees'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={admYear}
              onChange={(e) => setAdmYear(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              {masterConfig.academicYears.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={() =>
                exportCsv(
                  `admission-fund-${admYear}.csv`,
                  ['Class', 'Applicants', 'Paid Count', 'Expected (BDT)', 'Collected (BDT)', 'Due (BDT)'],
                  byClass.map((r) => [r.cls, r.total, r.paid, r.expected, r.collected, r.expected - r.collected])
                )
              }
              disabled={byClass.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8] disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563eb] text-white"
            >
              <Printer className="w-3.5 h-3.5" /> {bn ? 'প্রিন্ট' : 'Print'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 print:grid-cols-3 gap-3">
          <div className="bg-white rounded-xl border border-slate-200 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500">{bn ? 'মোট আবেদন' : 'Applicants'}</div>
            <div className="text-xl font-bold text-slate-900 tabular-nums mt-1">{applications.length}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3.5">
            <div className="text-[11px] font-semibold text-slate-500">{bn ? 'মোট প্রত্যাশিত' : 'Expected Fee'}</div>
            <div className="text-xl font-bold text-[#1e40af] tabular-nums mt-1">৳{grandExpected.toLocaleString('en-US')}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-3.5 col-span-2 sm:col-span-1 print:col-span-1">
            <div className="text-[11px] font-semibold text-slate-500">{bn ? 'মোট আদায়' : 'Collected'}</div>
            <div className="text-xl font-bold text-emerald-700 tabular-nums mt-1">৳{grandCollected.toLocaleString('en-US')}</div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          {loadingApps ? (
            <div className="py-10 text-center text-xs text-slate-500">Loading...</div>
          ) : byClass.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {bn ? 'কোনো আবেদন ডেটা নেই।' : 'No admission data available.'}
            </div>
          ) : (
            <>
              <div className="md:hidden print:hidden divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                {byClass.map((r) => (
                  <div key={r.cls} className="p-3.5 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">{r.cls}</span>
                      <span className="text-[11px] tabular-nums text-slate-600">
                        {bn ? 'আবেদন' : 'Applicants'}: {r.total} · {bn ? 'পরিশোধিত' : 'Paid'}: {r.paid}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
                      <span className="text-slate-600">{bn ? 'প্রত্যাশিত' : 'Expected'}: ৳{r.expected.toLocaleString('en-US')}</span>
                      <span className="font-bold text-emerald-700">{bn ? 'আদায়' : 'Collected'}: ৳{r.collected.toLocaleString('en-US')}</span>
                      <span className="text-amber-700">{bn ? 'বকেয়া' : 'Due'}: ৳{Math.max(0, r.expected - r.collected).toLocaleString('en-US')}</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block print:block overflow-x-auto print:overflow-visible">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#eff6ff] text-[#1e40af] border-b border-slate-200">
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'শ্রেণি' : 'Class'}</th>
                      <th className="px-3 py-2 text-right font-bold">{bn ? 'আবেদন' : 'Applicants'}</th>
                      <th className="px-3 py-2 text-right font-bold">{bn ? 'পরিশোধিত' : 'Paid'}</th>
                      <th className="px-3 py-2 text-right font-bold">{bn ? 'প্রত্যাশিত' : 'Expected'}</th>
                      <th className="px-3 py-2 text-right font-bold">{bn ? 'আদায়' : 'Collected'}</th>
                      <th className="px-3 py-2 text-right font-bold">{bn ? 'বকেয়া' : 'Due'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {byClass.map((r) => (
                      <tr key={r.cls}>
                        <td className="px-3 py-2 font-bold text-slate-900">{r.cls}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.total}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.paid}</td>
                        <td className="px-3 py-2 text-right tabular-nums">৳{r.expected.toLocaleString('en-US')}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-bold text-emerald-700">
                          ৳{r.collected.toLocaleString('en-US')}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-amber-700">
                          ৳{Math.max(0, r.expected - r.collected).toLocaleString('en-US')}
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
    );
  }

  // ==================== 7, 8 & 9. APPLICANT INFO / REGISTER / COLLECTION ====================
  if (
    mode === 'adm-rep-applicant-info' ||
    mode === 'adm-rep-register' ||
    mode === 'adm-rep-collection'
  ) {
    const isRegister = mode === 'adm-rep-register';
    const isCollection = mode === 'adm-rep-collection';

    const list = applications.filter((a) => {
      if (isRegister && a.status !== 'enrolled') return false;
      if (!isRegister && statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (classFilter !== 'ALL' && a.className !== classFilter) return false;
      const q = searchTerm.trim().toLowerCase();
      return (
        !q ||
        a.studentName.toLowerCase().includes(q) ||
        a.trackingId.toLowerCase().includes(q) ||
        a.guardianPhone.toLowerCase().includes(q)
      );
    });

    const title = isRegister
      ? bn ? 'ভর্তি রেজিস্টার (Admission Register)' : 'Admission Register (Enrolled Students)'
      : isCollection
        ? bn ? 'ভর্তি ফি আদায় তথ্য (Collection Info)' : 'Admission Fee Collection Info'
        : bn ? 'আবেদনকারীর তথ্য রিপোর্ট' : 'Applicant Information Report';

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
                {isCollection ? <Receipt className="w-5 h-5" /> : <FileSpreadsheet className="w-5 h-5" />}
              </div>
              <h2 className="text-base font-bold text-slate-900">{title}</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  exportCsv(
                    `${mode}-${admYear}.csv`,
                    ['Tracking ID', 'Date', 'Name', 'Class', 'Guardian', 'Phone', 'Status', 'Student ID', 'Mark', 'Payment'],
                    list.map((a) => [
                      a.trackingId,
                      a.appliedDate,
                      a.studentName,
                      a.className,
                      a.guardianName,
                      a.guardianPhone,
                      a.status,
                      a.enrolledStudentCode || '',
                      a.examMark ?? '',
                      a.paymentStatus || (a.status === 'enrolled' ? 'Paid' : 'Unpaid'),
                    ])
                  )
                }
                disabled={list.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8] disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563eb] text-white"
              >
                <Printer className="w-3.5 h-3.5" /> {bn ? 'প্রিন্ট' : 'Print'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <select
              value={admYear}
              onChange={(e) => setAdmYear(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              {masterConfig.academicYears.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="ALL">{bn ? 'সকল শ্রেণি' : 'All Classes'}</option>
              {masterConfig.classes.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            {!isRegister && (
              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'all' | 'pending' | 'approved' | 'enrolled' | 'rejected')
                }
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="all">{bn ? 'সকল স্ট্যাটাস' : 'All Status'}</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="enrolled">Enrolled</option>
                <option value="rejected">Rejected</option>
              </select>
            )}
            <div className={`relative ${isRegister ? 'col-span-2 sm:col-span-1' : ''}`}>
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={bn ? 'খুঁজুন...' : 'Search...'}
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          {loadingApps ? (
            <div className="py-10 text-center text-xs text-slate-500">Loading...</div>
          ) : list.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {bn ? 'কোনো রেকর্ড পাওয়া যায়নি।' : 'No records found.'}
            </div>
          ) : (
            <>
              <div className="md:hidden print:hidden divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                {list.map((a, i) => (
                  <div key={a.id} className="p-3.5 space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        <span className="tabular-nums text-slate-400 mr-1.5">{i + 1}.</span>
                        {a.studentName}
                      </span>
                      <span className="capitalize text-[11px] font-semibold text-[#1e40af]">
                        {isCollection
                          ? a.paymentStatus || (a.status === 'enrolled' ? 'Paid' : 'Unpaid')
                          : a.status}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {a.trackingId} · {a.className} ({a.shift})
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {a.guardianName} · <span className="tabular-nums">{a.guardianPhone}</span>
                    </div>
                    {(isRegister || isCollection) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        {isRegister && (
                          <span className="font-mono font-bold text-[#1d4ed8]">
                            ID: {a.enrolledStudentCode || '—'}
                          </span>
                        )}
                        {isCollection && (
                          <span className="tabular-nums font-bold text-slate-900">
                            ৳{(a.feePaid ?? classFeeLookup(a.className)).toLocaleString('en-US')}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="hidden md:block print:block overflow-x-auto print:overflow-visible">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#eff6ff] text-[#1e40af] border-b border-slate-200">
                      <th className="px-3 py-2 text-left font-bold">#</th>
                      <th className="px-3 py-2 text-left font-bold">Tracking ID</th>
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'নাম' : 'Student Name'}</th>
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'শ্রেণি' : 'Class'}</th>
                      <th className="px-3 py-2 text-left font-bold">{bn ? 'অভিভাবক / ফোন' : 'Guardian / Phone'}</th>
                      {isRegister && <th className="px-3 py-2 text-left font-bold">{bn ? 'স্টুডেন্ট আইডি' : 'Student Code'}</th>}
                      {isCollection && <th className="px-3 py-2 text-right font-bold">{bn ? 'ফি (৳)' : 'Fee (BDT)'}</th>}
                      <th className="px-3 py-2 text-left font-bold">{isCollection ? 'Payment' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {list.map((a, i) => (
                      <tr key={a.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 tabular-nums text-slate-500">{i + 1}</td>
                        <td className="px-3 py-2 font-mono text-[11px]">{a.trackingId}</td>
                        <td className="px-3 py-2 font-semibold text-slate-900">{a.studentName}</td>
                        <td className="px-3 py-2">{a.className} ({a.shift})</td>
                        <td className="px-3 py-2">
                          {a.guardianName} · <span className="tabular-nums text-slate-600">{a.guardianPhone}</span>
                        </td>
                        {isRegister && (
                          <td className="px-3 py-2 font-mono font-bold text-[#1d4ed8]">
                            {a.enrolledStudentCode || '—'}
                          </td>
                        )}
                        {isCollection && (
                          <td className="px-3 py-2 text-right tabular-nums font-bold">
                            ৳{(a.feePaid ?? classFeeLookup(a.className)).toLocaleString('en-US')}
                          </td>
                        )}
                        <td className="px-3 py-2 capitalize font-semibold">
                          {isCollection
                            ? a.paymentStatus || (a.status === 'enrolled' ? 'Paid' : 'Unpaid')
                            : a.status}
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
    );
  }

  // ==================== 10. ADMISSION SUBJECT DETAILS REPORT ====================
  if (mode === 'adm-rep-subject') {
    const mappings = admissionConfig.subjectMappings || [];
    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {bn ? 'ভর্তি পরীক্ষার বিষয় বিস্তারিত রিপোর্ট' : 'Admission Subject Details Report'}
              </h2>
              <p className="text-xs text-slate-500">
                {bn ? 'শ্রেণি ও গ্রুপভিত্তিক নির্ধারিত ভর্তি পরীক্ষার বিষয় তালিকা' : 'Printable overview of configured admission exam subjects'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563eb] text-white"
          >
            <Printer className="w-3.5 h-3.5" /> {bn ? 'প্রিন্ট' : 'Print'}
          </button>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 print:p-5">
          {mappings.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {bn ? 'এখনো কোনো বিষয় ম্যাপিং করা হয়নি।' : 'No subject mappings configured yet.'}
            </div>
          ) : (
            <>
              <div className="md:hidden print:hidden divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                {mappings.map((m) => (
                  <div key={m.id} className="p-3.5 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">{m.className}</span>
                      <span className="text-[11px] text-slate-600">{m.group}</span>
                    </div>
                    <div className="text-[11px] text-slate-700">{m.subjects.join(', ')}</div>
                    <div className="text-[11px] tabular-nums font-semibold text-[#1e40af]">
                      {bn ? 'পূর্ণমান' : 'Full'}: {m.fullMarks} · {bn ? 'পাস' : 'Pass'}: {m.passMarks}
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden md:block print:block overflow-x-auto print:overflow-visible">
                <table className="w-full text-xs border-collapse border border-slate-200">
                  <thead>
                    <tr className="bg-[#eff6ff] text-[#1e40af]">
                      <th className="border border-slate-200 px-3 py-2 text-left font-bold">{bn ? 'শ্রেণি' : 'Class'}</th>
                      <th className="border border-slate-200 px-3 py-2 text-left font-bold">{bn ? 'গ্রুপ' : 'Group'}</th>
                      <th className="border border-slate-200 px-3 py-2 text-left font-bold">{bn ? 'বিষয়সমূহ' : 'Subjects'}</th>
                      <th className="border border-slate-200 px-3 py-2 text-center font-bold">{bn ? 'পূর্ণমান' : 'Full Marks'}</th>
                      <th className="border border-slate-200 px-3 py-2 text-center font-bold">{bn ? 'পাস নম্বর' : 'Pass Marks'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mappings.map((m) => (
                      <tr key={m.id}>
                        <td className="border border-slate-200 px-3 py-2 font-bold text-slate-900">{m.className}</td>
                        <td className="border border-slate-200 px-3 py-2">{m.group}</td>
                        <td className="border border-slate-200 px-3 py-2">{m.subjects.join(', ')}</td>
                        <td className="border border-slate-200 px-3 py-2 text-center tabular-nums">{m.fullMarks}</td>
                        <td className="border border-slate-200 px-3 py-2 text-center tabular-nums">{m.passMarks}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // ==================== 11. HELP MATE — SUPPORT PORTAL ====================
  if (mode === 'help-support') {
    const faqs = [
      {
        q: bn ? 'কিভাবে নতুন শিক্ষাবর্ষ বা শ্রেণি যোগ করবেন?' : 'How do I add a new academic year or class?',
        a: bn
          ? 'Master Settings → Institute Setup → Startup এবং Class Setup → Mapping থেকে নতুন শিক্ষাবর্ষ, বিভাগ, শ্রেণি ও শাখা যোগ করুন।'
          : 'Go to Master Settings → Institute Setup → Startup and Class Setup → Mapping to add years, departments, classes, and sections.',
      },
      {
        q: bn ? 'শিক্ষক বা স্টাফদের জন্য আলাদা লগইন কিভাবে দেবেন?' : 'How do I issue logins for teachers and staff?',
        a: bn
          ? 'Administration → User Management → Auto Enroll অথবা Create User থেকে ইউজারনেম ও পাসওয়ার্ড তৈরি করে দিন।'
          : 'Use Administration → User Management → Auto Enroll or Create User to generate staff portal credentials and assign permissions.',
      },
      {
        q: bn ? 'এসএমএস ব্যালেন্স শেষ হলে কি করবেন?' : 'How do I recharge SMS credits?',
        a: bn
          ? 'Message & Notification → Create → Purchase SMS থেকে প্যাকেজ ও পেমেন্ট TrxID জমা দিন।'
          : 'Open Message & Notification → Create → Purchase SMS and submit your quantity and payment transaction reference.',
      },
    ];

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center shrink-0">
              <HelpCircle className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {bn ? 'হেল্প মেট — সাপোর্ট পোর্টাল' : 'Help Mate — Support Portal'}
              </h2>
              <p className="text-xs text-slate-500">
                {bn
                  ? 'যেকোনো কারিগরি সহায়তা, প্রশিক্ষণ বা বিলিং প্রশ্নের জন্য যোগাযোগ করুন'
                  : 'Get technical assistance, onboarding guides, and direct support channels'}
              </p>
            </div>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('help-token')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
            >
              {bn ? 'নতুন টোকেন জমা দিন' : 'Submit Support Token'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1.5">
            <Phone className="w-5 h-5 text-[#2563eb]" />
            <div className="text-xs font-bold text-slate-900">{bn ? 'হেল্পলাইন' : 'Helpline Phone'}</div>
            <div className="text-sm font-semibold text-[#1e40af] tabular-nums">
              {institute.phone || '+880 1700-000000'}
            </div>
            <div className="text-[11px] text-slate-500">{bn ? 'শনি–বৃহঃ, সকাল ৯টা – রাত ৯টা' : 'Sat–Thu, 9:00 AM – 9:00 PM'}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1.5">
            <Mail className="w-5 h-5 text-[#2563eb]" />
            <div className="text-xs font-bold text-slate-900">{bn ? 'ইমেইল সাপোর্ট' : 'Email Support'}</div>
            <div className="text-sm font-semibold text-[#1e40af] truncate">
              {institute.email || 'support@instituteportal.edu'}
            </div>
            <div className="text-[11px] text-slate-500">{bn ? 'গড় উত্তর সময়: ২ ঘণ্টার মধ্যে' : 'Avg response within 2 hours'}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1.5">
            <MessageSquare className="w-5 h-5 text-[#2563eb]" />
            <div className="text-xs font-bold text-slate-900">{bn ? 'প্রতিষ্ঠান কোড' : 'Institute Code'}</div>
            <div className="text-sm font-mono font-bold text-slate-900">{institute.code}</div>
            <div className="text-[11px] text-slate-500">
              {bn ? 'যোগাযোগের সময় এই কোডটি উল্লেখ করুন' : 'Quote this code when contacting support'}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">
            {bn ? 'সাধারণ জিজ্ঞাসা (FAQ)' : 'Frequently Asked Questions'}
          </h3>
          <div className="divide-y divide-slate-100">
            {faqs.map((f, i) => (
              <div key={i} className="py-3 first:pt-0 last:pb-0">
                <div className="text-xs font-bold text-slate-900">{f.q}</div>
                <div className="text-xs text-slate-600 mt-1">{f.a}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ==================== 12. HELP MATE — BILLING INFO ====================
  if (mode === 'help-billing') {
    const smsValue = Number(
      (
        ((institute.smsBalanceNonMasking ?? 0) + (institute.smsBalanceMasking ?? 0)) *
        Number(institute.smsRate || 0.35)
      ).toFixed(2)
    );
    const usagePct =
      institute.studentLimit > 0
        ? Math.min(100, Math.round((activeStudents.length / institute.studentLimit) * 100))
        : 0;

    return (
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {bn ? 'বিলিং তথ্য ও স্টেটমেন্ট' : 'Billing Info & Statement'}
              </h2>
              <p className="text-xs text-slate-500">
                {bn ? 'প্ল্যান, শিক্ষার্থী কোটা এবং এসএমএস ব্যালেন্সের প্রিন্টযোগ্য বিবরণী' : 'Subscription quota, SMS credit valuation, and printable statement'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('help-subscription')}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
              >
                {bn ? 'সাবস্ক্রিপশন তথ্য' : 'Subscription Info'}
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563eb] text-white"
            >
              <Printer className="w-3.5 h-3.5" /> {bn ? 'প্রিন্ট' : 'Print Statement'}
            </button>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6 print:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between border-b border-slate-200 pb-4 gap-3">
            <div>
              <div className="text-lg font-bold text-[#1e40af]">{institute.name}</div>
              <div className="text-xs text-slate-500">Code: {institute.code} · {institute.address || ''}</div>
            </div>
            <div className="sm:text-right print:text-right text-xs">
              <div className="font-bold text-slate-900 uppercase">{institute.planName || 'Standard'} Plan</div>
              <div className="text-slate-500">
                {bn ? 'স্ট্যাটাস' : 'Status'}: <span className="font-semibold text-emerald-700 capitalize">{institute.status}</span>
              </div>
              {institute.subscriptionExpiresAt && (
                <div className="text-slate-500">
                  {bn ? 'মেয়াদ' : 'Valid Until'}: {institute.subscriptionExpiresAt}
                </div>
              )}
            </div>
          </div>

          <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full text-xs border-collapse border border-slate-200">
              <thead>
                <tr className="bg-[#eff6ff] text-[#1e40af]">
                  <th className="border border-slate-200 px-3 py-2 text-left font-bold">{bn ? 'বিবরণ' : 'Line Item'}</th>
                  <th className="border border-slate-200 px-3 py-2 text-right font-bold">{bn ? 'ব্যবহৃত / ব্যালেন্স' : 'Used / Balance'}</th>
                  <th className="border border-slate-200 px-3 py-2 text-right font-bold">{bn ? 'সীমা / দর' : 'Quota / Rate'}</th>
                  <th className="border border-slate-200 px-3 py-2 text-right font-bold">{bn ? 'অবস্থা / মূল্য' : 'Status / Value'}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-slate-200 px-3 py-2.5 font-medium text-slate-900">
                    {bn ? 'সক্রিয় শিক্ষার্থী লাইসেন্স' : 'Active Student Capacity'}
                  </td>
                  <td className="border border-slate-200 px-3 py-2.5 text-right tabular-nums font-bold">
                    {activeStudents.length}
                  </td>
                  <td className="border border-slate-200 px-3 py-2.5 text-right tabular-nums">
                    {institute.studentLimit || 'Unlimited'}
                  </td>
                  <td className="border border-slate-200 px-3 py-2.5 text-right tabular-nums text-[#1e40af] font-semibold">
                    {usagePct}% used
                  </td>
                </tr>
                <tr>
                  <td className="border border-slate-200 px-3 py-2.5 text-slate-700">
                    {bn ? 'নন-মাস্কিং এসএমএস ব্যালেন্স' : 'Non-Masking SMS Balance'}
                  </td>
                  <td className="border border-slate-200 px-3 py-2.5 text-right tabular-nums">
                    {(institute.smsBalanceNonMasking ?? 0).toLocaleString('en-US')} SMS
                  </td>
                  <td className="border border-slate-200 px-3 py-2.5 text-right tabular-nums">
                    ৳{Number(institute.smsRate || 0.35).toFixed(2)}/SMS
                  </td>
                  <td className="border border-slate-200 px-3 py-2.5 text-right text-slate-600 tabular-nums">
                    ৳{((institute.smsBalanceNonMasking ?? 0) * Number(institute.smsRate || 0.35)).toLocaleString('en-US')}
                  </td>
                </tr>
                <tr>
                  <td className="border border-slate-200 px-3 py-2.5 text-slate-700">
                    {bn ? 'মাস্কিং এসএমএস ব্যালেন্স' : 'Masking SMS Balance'}
                  </td>
                  <td className="border border-slate-200 px-3 py-2.5 text-right tabular-nums">
                    {(institute.smsBalanceMasking ?? 0).toLocaleString('en-US')} SMS
                  </td>
                  <td className="border border-slate-200 px-3 py-2.5 text-right tabular-nums">
                    ৳{Number(institute.smsRate || 0.35).toFixed(2)}+/SMS
                  </td>
                  <td className="border border-slate-200 px-3 py-2.5 text-right text-slate-600 tabular-nums">
                    Prepaid
                  </td>
                </tr>
                <tr className="bg-slate-50 font-bold">
                  <td colSpan={3} className="border border-slate-200 px-3 py-2.5 text-right text-slate-900">
                    {bn ? 'মোট প্রিপেইড এসএমএস মূল্যমান' : 'Total Prepaid SMS Value'}
                  </td>
                  <td className="border border-slate-200 px-3 py-2.5 text-right tabular-nums text-[#1e40af] text-sm">
                    ৳{smsValue.toLocaleString('en-US')}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // ==================== 13. HELP MATE — TOKEN SUBMIT ====================
  const tickets = admissionConfig.supportTickets || [];

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tkSubject.trim() || !tkDesc.trim()) return;
    const item: SupportTicketItem = {
      id: `tk_${Date.now().toString(36)}`,
      tokenNo: `TK-${new Date().getFullYear().toString().slice(-2)}${String(tickets.length + 1).padStart(4, '0')}`,
      date: new Date().toISOString().slice(0, 10),
      subject: tkSubject.trim(),
      category: tkCategory,
      priority: tkPriority,
      description: tkDesc.trim(),
      status: 'Open',
      submittedBy: currentUserLabel,
    };
    await persistAdmConfig(
      { ...admissionConfig, supportTickets: [item, ...tickets] },
      bn ? `সাপোর্ট টোকেন জমা হয়েছে (${item.tokenNo})।` : `Support token submitted (${item.tokenNo}).`
    );
    setTkSubject('');
    setTkDesc('');
  };

  const toggleTicketStatus = async (id: string) => {
    if (!canManageUsers) return;
    await persistAdmConfig(
      {
        ...admissionConfig,
        supportTickets: tickets.map((t) =>
          t.id === id
            ? { ...t, status: t.status === 'Open' ? 'Resolved' : 'Open' }
            : t
        ),
      },
      bn ? 'টোকেন স্ট্যাটাস আপডেট হয়েছে।' : 'Token status updated.'
    );
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-2.5">
        <div className="w-9 h-9 rounded-lg bg-[#eff6ff] text-[#2563eb] flex items-center justify-center">
          <Users className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-slate-900">
            {bn ? 'সাপোর্ট টোকেন সাবমিট' : 'Submit Support Token'}
          </h2>
          <p className="text-xs text-slate-500">
            {bn
              ? 'কোনো সমস্যা বা নতুন ফিচার রিকোয়েস্ট থাকলে টোকেন জমা দিন ও স্ট্যাটাস দেখুন'
              : 'Open a tracked support ticket and monitor resolution status'}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`ip-anim-toast px-4 py-2.5 rounded-lg text-xs font-medium border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <form
          onSubmit={handleSubmitTicket}
          className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-4 space-y-3 h-fit"
        >
          <h3 className="text-sm font-bold text-slate-900">
            {bn ? 'নতুন টোকেন' : 'New Support Token'}
          </h3>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {bn ? 'বিষয়' : 'Subject'}
            </label>
            <input
              type="text"
              required
              value={tkSubject}
              onChange={(e) => setTkSubject(e.target.value)}
              placeholder={bn ? 'সমস্যার সংক্ষিপ্ত শিরোনাম' : 'Brief summary of your issue'}
              className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'ক্যাটাগরি' : 'Category'}
              </label>
              <select
                value={tkCategory}
                onChange={(e) => setTkCategory(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="Technical Issue">Technical Issue</option>
                <option value="Billing & SMS">Billing & SMS</option>
                <option value="Exam & Result">Exam & Result</option>
                <option value="Training / Setup">Training / Setup</option>
                <option value="Feature Request">Feature Request</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {bn ? 'অগ্রাধিকার' : 'Priority'}
              </label>
              <select
                value={tkPriority}
                onChange={(e) => setTkPriority(e.target.value as 'Normal' | 'High' | 'Urgent')}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="Normal">Normal</option>
                <option value="High">High</option>
                <option value="Urgent">Urgent</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {bn ? 'বিস্তারিত বিবরণ' : 'Description'}
            </label>
            <textarea
              required
              rows={4}
              value={tkDesc}
              onChange={(e) => setTkDesc(e.target.value)}
              placeholder={bn ? 'বিস্তারিত লিখুন...' : 'Describe the issue or request in detail...'}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563eb] text-white hover:bg-[#1d4ed8] disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {bn ? 'টোকেন জমা দিন' : 'Submit Token'}
          </button>
        </form>

        <div className="lg:col-span-3 bg-white rounded-xl border border-slate-200 p-4">
          <h3 className="text-sm font-bold text-slate-900 mb-3">
            {bn ? 'জমাকৃত টোকেনসমূহ' : 'Submitted Tokens'} ({tickets.length})
          </h3>
          {tickets.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {bn ? 'এখনো কোনো সাপোর্ট টোকেন জমা দেওয়া হয়নি।' : 'No support tokens submitted yet.'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {tickets.map((t) => (
                <div key={t.id} className="border border-slate-200 rounded-lg p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-[11px] font-bold text-[#1d4ed8] mr-2">
                        {t.tokenNo}
                      </span>
                      <span className="font-bold text-xs text-slate-900">{t.subject}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-bold rounded ${
                          t.status === 'Resolved'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}
                      >
                        {t.status}
                      </span>
                      {canManageUsers && (
                        <button
                          type="button"
                          onClick={() => toggleTicketStatus(t.id)}
                          className="text-[11px] text-[#2563eb] hover:underline font-semibold"
                        >
                          {t.status === 'Resolved' ? (bn ? 'পুনরায় খুলুন' : 'Reopen') : (bn ? 'সমাধান' : 'Mark Resolved')}
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 whitespace-pre-wrap">{t.description}</p>
                  <div className="text-[10px] text-slate-400 mt-1.5">
                    {t.date} · {t.category} · {t.priority} · {t.submittedBy}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
