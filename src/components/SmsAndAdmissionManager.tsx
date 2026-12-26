import React, { useEffect, useMemo, useState } from 'react';
import {
  hasDigitsInName,
  isValidPhone11,
  sanitizeNameOnly,
  sanitizePhoneInput,
} from '../lib/inputValidation';
import {
  CheckCircle2,
  Download,
  FilePlus2,
  MessageSquare,
  Plus,
  Printer,
  Save,
  Send,
  Settings,
  Trash2,
  UserCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  listPublicSubmissions,
  updatePublicSubmissionStatus,
} from '../services/publicLinkService';
import {
  approveAndEnrollApplicant,
  countSmsParts,
  dispatchSmsCampaign,
  getAdmissionRecord,
  getSmsLogs,
  saveAdmissionApplications,
  saveAdmissionConfig,
  saveSmsConfig,
} from '../services/utilitiesService';
import type {
  AcademicMasterPayload,
  AdmissionApplication,
  AdmissionConfigPayload,
  Institute,
  InstituteStats,
  PublicSubmissionDoc,
  SmsConfigPayload,
  SmsLogEntry,
  StaffMemberRecord,
  StudentGender,
  StudentRecord,
  StudentReligion,
} from '../types/portal';

interface SmsAndAdmissionManagerProps {
  mode: 'msg-sms' | 'adm-online';
  initialSmsTab?: 'compose' | 'templates';
  initialAudienceType?: 'all-students' | 'class-section' | 'all-staff' | 'manual';
  initialAdmTab?: 'queue' | 'apply' | 'settings';
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  students: StudentRecord[];
  staff: StaffMemberRecord[];
  smsConfig: SmsConfigPayload;
  admissionConfig: AdmissionConfigPayload;
  onSmsConfigUpdated: (cfg: SmsConfigPayload) => void;
  onSmsBalancesUpdated: (masking: number, nonMasking: number) => void;
  onAdmissionConfigUpdated: (cfg: AdmissionConfigPayload) => void;
  onStudentsEnrolled: (allStudents: StudentRecord[], nextStats: InstituteStats) => void;
}

export const SmsAndAdmissionManager: React.FC<SmsAndAdmissionManagerProps> = ({
  mode,
  initialSmsTab,
  initialAudienceType,
  initialAdmTab,
  institute,
  currentUid,
  canEdit,
  masterConfig,
  students,
  staff,
  smsConfig,
  admissionConfig,
  onSmsConfigUpdated,
  onSmsBalancesUpdated,
  onAdmissionConfigUpdated,
  onStudentsEnrolled,
}) => {
  const activeYear = masterConfig.activeYear || masterConfig.academicYears[0] || '2026';

  const defaultChannel =
    masterConfig.generalConfig?.defaultSmsType === 'Masking' ? 'masking' : 'non-masking';

  // ==================== SMS STATES ====================
  const [smsTab, setSmsTab] = useState<'compose' | 'templates'>(initialSmsTab || 'compose');
  const [channel, setChannel] = useState<'non-masking' | 'masking'>(defaultChannel);
  const [audienceType, setAudienceType] = useState<
    'all-students' | 'class-section' | 'all-staff' | 'manual'
  >(initialAudienceType || 'all-students');

  useEffect(() => {
    setChannel(
      masterConfig.generalConfig?.defaultSmsType === 'Masking' ? 'masking' : 'non-masking'
    );
  }, [masterConfig.generalConfig?.defaultSmsType]);

  useEffect(() => {
    if (initialSmsTab) setSmsTab(initialSmsTab);
  }, [initialSmsTab]);

  useEffect(() => {
    if (initialAudienceType) setAudienceType(initialAudienceType);
  }, [initialAudienceType]);
  const [filterYear, setFilterYear] = useState(activeYear);
  const [filterDept, setFilterDept] = useState(masterConfig.departments[0] || '');
  const [filterClass, setFilterClass] = useState(masterConfig.classes[0] || '');
  const [filterShift, setFilterShift] = useState(masterConfig.shifts[0] || 'Day');
  const [filterSection, setFilterSection] = useState(masterConfig.sections[0] || 'A');
  const [manualNumbers, setManualNumbers] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [smsMessage, setSmsMessage] = useState(smsConfig.templates[0]?.body || '');
  const [smsLogs, setSmsLogs] = useState<SmsLogEntry[]>([]);
  const [loadingSmsLogs, setLoadingSmsLogs] = useState(false);

  const [newTplTitle, setNewTplTitle] = useState('');
  const [newTplBody, setNewTplBody] = useState('');

  // ==================== ADMISSION STATES ====================
  const [admTab, setAdmTab] = useState<'queue' | 'apply' | 'settings'>(initialAdmTab || 'queue');

  useEffect(() => {
    if (initialAdmTab) setAdmTab(initialAdmTab);
  }, [initialAdmTab]);
  const [admYear, setAdmYear] = useState(admissionConfig.academicYear || activeYear);
  const [applications, setApplications] = useState<AdmissionApplication[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'pending' | 'approved' | 'enrolled' | 'rejected'
  >('all');
  const [admSearch, setAdmSearch] = useState('');
  const [slipModalApp, setSlipModalApp] = useState<AdmissionApplication | null>(null);

  // New Applicant form states
  const [appDept, setAppDept] = useState(masterConfig.departments[0] || '');
  const [appClass, setAppClass] = useState(
    admissionConfig.openClasses[0] || masterConfig.classes[0] || ''
  );
  const [appShift, setAppShift] = useState(masterConfig.shifts[0] || 'Day');
  const [appGroup, setAppGroup] = useState(masterConfig.groups[0] || 'Common');
  const [appName, setAppName] = useState('');
  const [appGender, setAppGender] = useState<StudentGender>('Male');
  const [appReligion, setAppReligion] = useState<StudentReligion>('Islam');
  const [appDob, setAppDob] = useState('2012-01-15');
  const [appGuardianName, setAppGuardianName] = useState('');
  const [appGuardianPhone, setAppGuardianPhone] = useState('');
  const [appPrevSchool, setAppPrevSchool] = useState('');
  const [appAddress, setAppAddress] = useState('');

  // Admission settings draft
  const [admSettingsDraft, setAdmSettingsDraft] = useState<AdmissionConfigPayload>(admissionConfig);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [pendingPublicAdmissions, setPendingPublicAdmissions] = useState<PublicSubmissionDoc[]>([]);

  useEffect(() => {
    if (mode === 'msg-sms') {
      let cancelled = false;
      setLoadingSmsLogs(true);
      getSmsLogs(institute.id, activeYear)
        .then((docData) => {
          if (!cancelled) setSmsLogs(docData.logs || []);
        })
        .catch(() => {
          if (!cancelled) setSmsLogs([]);
        })
        .finally(() => {
          if (!cancelled) setLoadingSmsLogs(false);
        });
      return () => {
        cancelled = true;
      };
    }

    let cancelled = false;
    setLoadingApps(true);
    Promise.all([
      getAdmissionRecord(institute.id, admYear),
      listPublicSubmissions(institute.id, 'admission').catch(() => [] as PublicSubmissionDoc[]),
    ])
      .then(([docData, pubSubs]) => {
        if (!cancelled) {
          setApplications(docData.applications || []);
          setPendingPublicAdmissions(pubSubs.filter((s) => s.status === 'new'));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setApplications([]);
          setPendingPublicAdmissions([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingApps(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, institute.id, activeYear, admYear]);

  // ==================== SMS COMPUTED ====================
  const resolvedRecipients = useMemo(() => {
    if (audienceType === 'all-students') {
      const seen = new Set<string>();
      const list: { name: string; phone: string }[] = [];
      students
        .filter((s) => s.status === 'active' && s.guardianPhone.trim().length >= 6)
        .forEach((s) => {
          const ph = s.guardianPhone.trim();
          if (!seen.has(ph)) {
            seen.add(ph);
            list.push({ name: s.name, phone: ph });
          }
        });
      return { label: 'All Active Students', items: list };
    }
    if (audienceType === 'class-section') {
      const seen = new Set<string>();
      const list: { name: string; phone: string }[] = [];
      students
        .filter(
          (s) =>
            s.status === 'active' &&
            s.academicYear === filterYear &&
            s.department === filterDept &&
            s.className === filterClass &&
            s.shift === filterShift &&
            s.section === filterSection &&
            s.guardianPhone.trim().length >= 6
        )
        .forEach((s) => {
          const ph = s.guardianPhone.trim();
          if (!seen.has(ph)) {
            seen.add(ph);
            list.push({ name: s.name, phone: ph });
          }
        });
      return {
        label: `${filterDept} · ${filterClass} (${filterShift}/${filterSection})`,
        items: list,
      };
    }
    if (audienceType === 'all-staff') {
      const seen = new Set<string>();
      const list: { name: string; phone: string }[] = [];
      staff
        .filter((st) => st.status === 'active' && st.phone.trim().length >= 6)
        .forEach((st) => {
          const ph = st.phone.trim();
          if (!seen.has(ph)) {
            seen.add(ph);
            list.push({ name: st.name, phone: ph });
          }
        });
      return { label: 'All Active Staff', items: list };
    }

    const parts = manualNumbers
      .split(/[\n,;]+/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 6);
    const unique = Array.from(new Set(parts));
    return {
      label: 'Custom Phone List',
      items: unique.map((p) => ({ name: 'Manual', phone: p })),
    };
  }, [
    audienceType,
    students,
    staff,
    filterYear,
    filterDept,
    filterClass,
    filterShift,
    filterSection,
    manualNumbers,
  ]);

  const smsStats = useMemo(() => countSmsParts(smsMessage.trim()), [smsMessage]);
  const requiredCredits = resolvedRecipients.items.length * smsStats.parts;
  const availableCredits =
    channel === 'masking' ? institute.smsBalanceMasking : institute.smsBalanceNonMasking;

  const handleSelectTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId);
    const found = smsConfig.templates.find((t) => t.id === tplId);
    if (found) setSmsMessage(found.body);
  };

  const handleExportRecipientsCsv = () => {
    if (resolvedRecipients.items.length === 0) return;
    const rows = [
      ['Name', 'Phone'],
      ...resolvedRecipients.items.map((r) => [r.name.replace(/"/g, '""'), r.phone]),
    ];
    const csv = rows.map((row) => row.map((c) => `"${c}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sms_recipients_${institute.code}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleQueueSms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await dispatchSmsCampaign({
        institute,
        uid: currentUid,
        yearId: activeYear,
        channel,
        audienceLabel: resolvedRecipients.label,
        phones: resolvedRecipients.items.map((i) => i.phone),
        message: smsMessage,
      });
      setSmsLogs(res.logDoc.logs);
      onSmsBalancesUpdated(res.nextMasking, res.nextNonMasking);
      setFeedback({
        type: 'ok',
        text: `Campaign queued (${resolvedRecipients.items.length} recipients). Credits deducted and logged.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to queue SMS campaign.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !newTplTitle.trim() || !newTplBody.trim()) return;
    const nextCfg: SmsConfigPayload = {
      ...smsConfig,
      templates: [
        ...smsConfig.templates,
        {
          id: `tpl_${Date.now().toString(36)}`,
          title: newTplTitle.trim(),
          body: newTplBody.trim(),
          category: 'general',
        },
      ],
    };
    setBusy(true);
    setFeedback(null);
    try {
      await saveSmsConfig(institute.id, currentUid, nextCfg);
      onSmsConfigUpdated(nextCfg);
      setNewTplTitle('');
      setNewTplBody('');
      setFeedback({ type: 'ok', text: 'SMS template saved.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save SMS template.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTemplate = async (tplId: string) => {
    if (!canEdit) return;
    const nextCfg: SmsConfigPayload = {
      ...smsConfig,
      templates: smsConfig.templates.filter((t) => t.id !== tplId),
    };
    setBusy(true);
    setFeedback(null);
    try {
      await saveSmsConfig(institute.id, currentUid, nextCfg);
      onSmsConfigUpdated(nextCfg);
      setFeedback({ type: 'ok', text: 'Template deleted.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete template.',
      });
    } finally {
      setBusy(false);
    }
  };

  // ==================== ADMISSION HANDLERS ====================
  const filteredApps = useMemo(() => {
    const q = admSearch.trim().toLowerCase();
    return applications.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (
        q &&
        !a.trackingId.toLowerCase().includes(q) &&
        !a.studentName.toLowerCase().includes(q) &&
        !a.guardianPhone.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [applications, statusFilter, admSearch]);

  const admCounts = useMemo(() => {
    return {
      total: applications.length,
      pending: applications.filter((a) => a.status === 'pending').length,
      enrolled: applications.filter((a) => a.status === 'enrolled').length,
      rejected: applications.filter((a) => a.status === 'rejected').length,
    };
  }, [applications]);

  const handleSubmitApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!appName.trim() || !appGuardianName.trim() || !appGuardianPhone.trim()) {
      setFeedback({ type: 'err', text: 'Applicant name, guardian name, and phone are required.' });
      return;
    }
    if (hasDigitsInName(appName) || hasDigitsInName(appGuardianName)) {
      setFeedback({
        type: 'err',
        text: 'Applicant and guardian names cannot contain numbers.',
      });
      return;
    }
    if (!isValidPhone11(appGuardianPhone)) {
      setFeedback({
        type: 'err',
        text: 'Guardian phone number must be exactly 11 digits.',
      });
      return;
    }

    const seq = String(applications.length + 1).padStart(4, '0');
    const trackingId = `ADM-${admYear}-${seq}`;
    const today = new Date().toISOString().slice(0, 10);

    const newApp: AdmissionApplication = {
      id: `adm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      trackingId,
      appliedDate: today,
      academicYear: admYear,
      department: appDept,
      className: appClass,
      shift: appShift,
      group: appGroup,
      studentName: appName.trim(),
      gender: appGender,
      religion: appReligion,
      dateOfBirth: appDob,
      guardianName: appGuardianName.trim(),
      guardianPhone: appGuardianPhone.trim(),
      previousSchool: appPrevSchool.trim() || 'N/A',
      address: appAddress.trim() || institute.address,
      status: 'pending',
      enrolledStudentCode: '',
    };

    const nextApps = [newApp, ...applications];
    setBusy(true);
    setFeedback(null);
    try {
      await saveAdmissionApplications(institute.id, currentUid, admYear, nextApps);
      setApplications(nextApps);
      setAppName('');
      setAppGuardianName('');
      setAppGuardianPhone('');
      setAppPrevSchool('');
      setAppAddress('');
      setAdmTab('queue');
      setSlipModalApp(newApp);
      setFeedback({
        type: 'ok',
        text: `Application ${trackingId} registered and awaiting review.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save application.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleApproveEnroll = async (appId: string) => {
    if (!canEdit) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await approveAndEnrollApplicant({
        institute,
        uid: currentUid,
        yearId: admYear,
        applications,
        appId,
        defaultSession: masterConfig.sessions[0] || 'N/A',
        defaultSection: masterConfig.sections[0] || 'A',
      });
      setApplications(res.applications);
      onStudentsEnrolled(res.allStudents, res.nextStats);
      setFeedback({
        type: 'ok',
        text: `${res.enrolledStudent.name} approved and enrolled automatically as ${res.enrolledStudent.studentCode} (Roll ${res.enrolledStudent.roll}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to approve & enroll applicant.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRejectApplication = async (appId: string) => {
    if (!canEdit) return;
    const nextApps = applications.map((a) =>
      a.id === appId ? { ...a, status: 'rejected' as const } : a
    );
    setBusy(true);
    setFeedback(null);
    try {
      await saveAdmissionApplications(institute.id, currentUid, admYear, nextApps);
      setApplications(nextApps);
      setFeedback({ type: 'ok', text: 'Application marked as rejected.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update application status.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleImportPublicAdmission = async (sub: PublicSubmissionDoc) => {
    if (!canEdit) return;
    setBusy(true);
    setFeedback(null);
    try {
      const targetYear = String(sub.payload.academicYear || admYear);
      const targetRecord =
        targetYear === admYear
          ? applications
          : (await getAdmissionRecord(institute.id, targetYear)).applications || [];
      const seq = String(targetRecord.length + 1).padStart(4, '0');
      const trackingId = `ADM-${targetYear}-${seq}`;
      const genderVal = String(sub.payload.gender || 'Male');
      const religionVal = String(sub.payload.religion || 'Islam');
      const newApp: AdmissionApplication = {
        id: `adm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        trackingId,
        appliedDate: sub.submittedAt.slice(0, 10) || new Date().toISOString().slice(0, 10),
        academicYear: targetYear,
        department: String(sub.payload.department || masterConfig.departments[0] || 'General'),
        className: String(sub.payload.className || masterConfig.classes[0] || ''),
        shift: String(sub.payload.shift || masterConfig.shifts[0] || 'Day'),
        group: String(sub.payload.group || masterConfig.groups[0] || 'Common'),
        studentName: String(sub.payload.studentName || 'Applicant'),
        gender: (genderVal === 'Female' ? 'Female' : 'Male') as StudentGender,
        religion: (
          ['Islam', 'Hinduism', 'Christianity', 'Buddhism'].includes(religionVal)
            ? religionVal
            : 'Islam'
        ) as StudentReligion,
        dateOfBirth: String(sub.payload.dateOfBirth || '2012-01-01'),
        guardianName: String(sub.payload.guardianName || ''),
        guardianPhone: String(sub.payload.guardianPhone || ''),
        previousSchool: String(sub.payload.previousSchool || 'N/A'),
        address: String(sub.payload.address || institute.address),
        status: 'pending',
        enrolledStudentCode: '',
        paymentRef: String(sub.payload.paymentRef || ''),
      };
      const nextApps = [newApp, ...targetRecord];
      await saveAdmissionApplications(institute.id, currentUid, targetYear, nextApps);
      await updatePublicSubmissionStatus(institute.id, sub.id, 'imported');
      if (targetYear === admYear) {
        setApplications(nextApps);
      }
      setPendingPublicAdmissions((prev) => prev.filter((x) => x.id !== sub.id));
      setFeedback({
        type: 'ok',
        text: `Imported ${newApp.studentName} as ${trackingId} into the review queue.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to import public submission.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRejectPublicAdmission = async (subId: string) => {
    if (!canEdit) return;
    setBusy(true);
    try {
      await updatePublicSubmissionStatus(institute.id, subId, 'rejected');
      setPendingPublicAdmissions((prev) => prev.filter((x) => x.id !== subId));
      setFeedback({ type: 'ok', text: 'Online admission submission dismissed.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to dismiss submission.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAdmSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    setFeedback(null);
    try {
      const mergedConfig: AdmissionConfigPayload = {
        ...admissionConfig,
        admissionOpen: admSettingsDraft.admissionOpen,
        academicYear: admSettingsDraft.academicYear,
        applicationFee: admSettingsDraft.applicationFee,
        notice: admSettingsDraft.notice,
        openClasses: admSettingsDraft.openClasses,
      };
      await saveAdmissionConfig(institute.id, currentUid, mergedConfig);
      onAdmissionConfigUpdated(mergedConfig);
      setAdmYear(mergedConfig.academicYear);
      setFeedback({ type: 'ok', text: 'Online admission portal settings saved.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save admission settings.',
      });
    } finally {
      setBusy(false);
    }
  };

  const toggleOpenClass = (cls: string) => {
    const exists = admSettingsDraft.openClasses.includes(cls);
    const next = exists
      ? admSettingsDraft.openClasses.filter((c) => c !== cls)
      : [...admSettingsDraft.openClasses, cls];
    setAdmSettingsDraft({ ...admSettingsDraft, openClasses: next });
  };

  // ==================== RENDER: BULK SMS ====================
  if (mode === 'msg-sms') {
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-bold text-slate-900">Message &amp; Notification Center</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Target guardians or staff, manage reusable SMS templates, and track credit balances
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <span className="text-slate-500">Masking: </span>
              <strong className="font-mono-num text-slate-900">{institute.smsBalanceMasking}</strong>
            </div>
            <div className="px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <span className="text-slate-500">Non-Masking: </span>
              <strong className="font-mono-num text-slate-900">{institute.smsBalanceNonMasking}</strong>
            </div>
            <button
              type="button"
              onClick={() => {
                setSmsTab('compose');
                setFeedback(null);
              }}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg border ${
                smsTab === 'compose'
                  ? 'bg-[#2563eb] text-white border-[#2563eb]'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              Send SMS &amp; Logs
            </button>
            <button
              type="button"
              onClick={() => {
                setSmsTab('templates');
                setFeedback(null);
              }}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg border ${
                smsTab === 'templates'
                  ? 'bg-[#2563eb] text-white border-[#2563eb]'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              Templates ({smsConfig.templates.length})
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`ip-anim-toast p-3.5 rounded-xl border text-xs ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {smsTab === 'compose' ? (
          <div className="space-y-6">
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-900">
              Campaigns validate and deduct credits from your institute balance and log recipients as{' '}
              <strong>Queued</strong> in your portal ledger. Use <strong>Export Recipients CSV</strong>{' '}
              if submitting batches through an external telecom panel.
            </div>

            <form
              onSubmit={handleQueueSms}
              className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    SMS Channel
                  </label>
                  <select
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as 'masking' | 'non-masking')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="non-masking">
                      Non-Masking (Bal: {institute.smsBalanceNonMasking})
                    </option>
                    <option value="masking">Masking (Bal: {institute.smsBalanceMasking})</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Target Audience
                  </label>
                  <select
                    value={audienceType}
                    onChange={(e) =>
                      setAudienceType(
                        e.target.value as
                          | 'all-students'
                          | 'class-section'
                          | 'all-staff'
                          | 'manual'
                      )
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="all-students">All Active Students (Guardians)</option>
                    <option value="class-section">Specific Class &amp; Section</option>
                    <option value="all-staff">All Active Staff &amp; Teachers</option>
                    <option value="manual">Manual Phone Numbers</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Load Saved Template
                  </label>
                  <select
                    value={selectedTemplateId}
                    onChange={(e) => handleSelectTemplate(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">-- Optional Template --</option>
                    {smsConfig.templates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {audienceType === 'class-section' && (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Year</label>
                    <select
                      value={filterYear}
                      onChange={(e) => setFilterYear(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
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
                      value={filterDept}
                      onChange={(e) => setFilterDept(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {masterConfig.departments.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Class</label>
                    <select
                      value={filterClass}
                      onChange={(e) => setFilterClass(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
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
                      value={filterShift}
                      onChange={(e) => setFilterShift(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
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
                      value={filterSection}
                      onChange={(e) => setFilterSection(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {masterConfig.sections.map((sec) => (
                        <option key={sec} value={sec}>
                          {sec}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {audienceType === 'manual' && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Phone Numbers (comma or newline separated)
                  </label>
                  <textarea
                    rows={2}
                    value={manualNumbers}
                    onChange={(e) => setManualNumbers(e.target.value)}
                    placeholder="017XXXXXXXX, 018XXXXXXXX"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-semibold text-slate-600">Message Text</label>
                  <span className="text-[11px] font-mono-num text-slate-500">
                    {smsStats.chars} chars · {smsStats.parts} SMS part{smsStats.parts === 1 ? '' : 's'}{' '}
                    ({smsStats.isUnicode ? 'Unicode / Bangla' : 'GSM-7'})
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={smsMessage}
                  onChange={(e) => setSmsMessage(e.target.value)}
                  disabled={!canEdit}
                  placeholder="Write your notice or guardian SMS here..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <div className="text-xs text-slate-600">
                  Valid Recipients:{' '}
                  <strong className="font-mono-num text-slate-900">
                    {resolvedRecipients.items.length}
                  </strong>{' '}
                  · Credits Required:{' '}
                  <strong
                    className={`font-mono-num ${
                      requiredCredits > availableCredits ? 'text-rose-700' : 'text-[#2563eb]'
                    }`}
                  >
                    {requiredCredits}
                  </strong>{' '}
                  / <span className="font-mono-num">{availableCredits}</span> available
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={resolvedRecipients.items.length === 0}
                    onClick={handleExportRecipientsCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Recipients CSV</span>
                  </button>
                  {canEdit && (
                    <button
                      type="submit"
                      disabled={
                        busy ||
                        resolvedRecipients.items.length === 0 ||
                        smsStats.parts === 0 ||
                        requiredCredits > availableCredits
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{busy ? 'Queuing...' : 'Queue & Deduct Credits'}</span>
                    </button>
                  )}
                </div>
              </div>
            </form>

            {/* Campaign History Log */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  SMS Dispatch Log ({activeYear})
                </h2>
                <span className="text-xs text-slate-500 font-mono-num">
                  {smsLogs.length} campaign{smsLogs.length === 1 ? '' : 's'}
                </span>
              </div>
              {loadingSmsLogs ? (
                <div className="py-8 text-center text-xs text-slate-500">Loading SMS logs...</div>
              ) : smsLogs.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No SMS campaigns logged for {activeYear} yet.
                </div>
              ) : (
                <>
                  <div className="md:hidden divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                    {smsLogs.map((log) => (
                      <div key={log.id} className="p-3.5 space-y-1.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="font-mono-num text-[11px] font-semibold text-slate-700">
                            {log.date}
                          </span>
                          <span className="inline-block px-2 py-0.5 text-[10px] font-semibold bg-blue-50 text-blue-800 border border-blue-200 rounded">
                            {log.status}
                          </span>
                        </div>
                        <div className="font-semibold text-slate-900">
                          {log.audienceLabel} · <span className="capitalize text-slate-600">{log.channel}</span>
                        </div>
                        <p className="text-slate-600 line-clamp-2">{log.message}</p>
                        <div className="flex items-center gap-3 text-[11px] font-mono-num text-slate-600">
                          <span>Recipients: <strong className="text-slate-900">{log.recipientCount}</strong></span>
                          <span>Credits: <strong className="text-slate-900">{log.creditsUsed}</strong></span>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                          <th className="py-2.5 px-3 font-semibold">Date &amp; Time</th>
                          <th className="py-2.5 px-3 font-semibold">Channel</th>
                          <th className="py-2.5 px-3 font-semibold">Audience</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Recipients</th>
                          <th className="py-2.5 px-3 font-semibold text-right">Credits</th>
                          <th className="py-2.5 px-3 font-semibold">Message</th>
                          <th className="py-2.5 px-3 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {smsLogs.map((log) => (
                          <tr key={log.id} className="border-b border-slate-100">
                            <td className="py-2.5 px-3 font-mono-num text-slate-700 whitespace-nowrap">
                              {log.date}
                            </td>
                            <td className="py-2.5 px-3 capitalize text-slate-800">{log.channel}</td>
                            <td className="py-2.5 px-3 text-slate-700">{log.audienceLabel}</td>
                            <td className="py-2.5 px-3 font-mono-num text-right text-slate-900">
                              {log.recipientCount}
                            </td>
                            <td className="py-2.5 px-3 font-mono-num text-right font-semibold text-slate-900">
                              {log.creditsUsed}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 max-w-xs truncate">
                              {log.message}
                            </td>
                            <td className="py-2.5 px-3">
                              <span className="inline-block px-2 py-0.5 text-[11px] font-semibold bg-blue-50 text-blue-800 border border-blue-200 rounded">
                                {log.status}
                              </span>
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
          /* SMS TEMPLATES MANAGER */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {canEdit && (
              <form
                onSubmit={handleAddTemplate}
                className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3 h-fit"
              >
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <MessageSquare className="w-4 h-4 text-[#2563eb]" />
                  <span>Create Reusable SMS Template</span>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Template Title
                  </label>
                  <input
                    type="text"
                    required
                    value={newTplTitle}
                    onChange={(e) => setNewTplTitle(e.target.value)}
                    placeholder="e.g. Exam Schedule Reminder"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Message Body
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={newTplBody}
                    onChange={(e) => setNewTplBody(e.target.value)}
                    placeholder="Dear Guardian, ..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Save Template</span>
                </button>
              </form>
            )}

            <div
              className={`${
                canEdit ? 'lg:col-span-7' : 'lg:col-span-12'
              } bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3`}
            >
              <h2 className="text-sm font-bold text-slate-900">Saved SMS Templates</h2>
              {smsConfig.templates.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No templates saved yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {smsConfig.templates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="p-3.5 rounded-lg border border-slate-200 flex flex-col sm:flex-row items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="text-xs font-bold text-slate-900">{tpl.title}</div>
                        <p className="text-xs text-slate-600 leading-relaxed">{tpl.body}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTemplateId(tpl.id);
                            setSmsMessage(tpl.body);
                            setSmsTab('compose');
                          }}
                          className="px-2.5 py-1 text-[11px] font-semibold text-[#2563eb] border border-blue-200 bg-blue-50 rounded-md hover:bg-blue-100"
                        >
                          Use
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteTemplate(tpl.id)}
                            className="p-1 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==================== RENDER: ONLINE ADMISSION ====================
  return (
    <div className="space-y-6">
      <div className="print:hidden bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-base font-bold text-slate-900">Online Admission Desk</h1>
            <span
              className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${
                admissionConfig.admissionOpen
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-slate-100 text-slate-700 border-slate-300'
              }`}
            >
              {admissionConfig.admissionOpen ? 'Intake Open' : 'Intake Closed'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Register applicants, print tracking slips, and enroll approved students in one click
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setAdmTab('queue');
              setFeedback(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border ${
              admTab === 'queue'
                ? 'bg-[#2563eb] text-white border-[#2563eb]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Applicants ({applications.length})</span>
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setAdmTab('apply');
                setFeedback(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border ${
                admTab === 'apply'
                  ? 'bg-[#2563eb] text-white border-[#2563eb]'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>New Application</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setAdmTab('settings');
              setAdmSettingsDraft(admissionConfig);
              setFeedback(null);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border ${
              admTab === 'settings'
                ? 'bg-[#2563eb] text-white border-[#2563eb]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Admission Settings</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`ip-anim-toast print:hidden p-3.5 rounded-xl border text-xs ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {admTab === 'queue' ? (
        <div className="print:hidden space-y-5">
          {pendingPublicAdmissions.length > 0 && (
            <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 space-y-3">
              <div>
                <h2 className="text-sm font-bold text-[#1e3a8a]">
                  New Public Online Submissions ({pendingPublicAdmissions.length})
                </h2>
                <p className="text-xs text-slate-600">
                  Submitted via your public ?admission=... link. Import to move into the Admission Queue.
                </p>
              </div>
              <div className="space-y-2">
                {pendingPublicAdmissions.map((sub) => (
                  <div
                    key={sub.id}
                    className="bg-white border border-blue-200 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900">
                        {String(sub.payload.studentName || '')} ·{' '}
                        <span className="text-[#2563eb]">{String(sub.payload.className || '')}</span>{' '}
                        ({String(sub.payload.academicYear || '')})
                      </div>
                      <div className="text-slate-600 mt-0.5">
                        Guardian: {String(sub.payload.guardianName || '')} ·{' '}
                        <span className="font-mono-num">{String(sub.payload.guardianPhone || '')}</span>
                        {sub.payload.paymentRef ? ` · Trx: ${String(sub.payload.paymentRef)}` : ''}
                      </div>
                    </div>
                    {canEdit && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleImportPublicAdmission(sub)}
                          className="px-3 py-1.5 rounded-lg bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-semibold disabled:opacity-50"
                        >
                          Import to Queue
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRejectPublicAdmission(sub.id)}
                          className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold disabled:opacity-50"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
              <div className="text-xs text-slate-500">Total Applicants ({admYear})</div>
              <div className="text-xl font-bold font-mono-num text-slate-900 mt-1">
                {admCounts.total}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
              <div className="text-xs text-slate-500">Pending Review</div>
              <div className="text-xl font-bold font-mono-num text-amber-700 mt-1">
                {admCounts.pending}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
              <div className="text-xs text-slate-500">Enrolled Students</div>
              <div className="text-xl font-bold font-mono-num text-emerald-700 mt-1">
                {admCounts.enrolled}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
              <div className="text-xs text-slate-500">Application Fee</div>
              <div className="text-xl font-bold font-mono-num text-slate-900 mt-1">
                ৳{admissionConfig.applicationFee}
              </div>
            </div>
          </div>

          {/* Filter & Register */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={admYear}
                  onChange={(e) => setAdmYear(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
                >
                  {masterConfig.academicYears.map((y) => (
                    <option key={y} value={y}>
                      Year {y}
                    </option>
                  ))}
                </select>
                {(['all', 'pending', 'enrolled', 'rejected'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg capitalize border ${
                      statusFilter === st
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={admSearch}
                onChange={(e) => setAdmSearch(e.target.value)}
                placeholder="Search Tracking ID, Name, Phone..."
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg sm:w-64"
              />
            </div>

            {loadingApps ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Loading admission register...
              </div>
            ) : filteredApps.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No admission applications found for the current filter.
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                  {filteredApps.map((app) => (
                    <div key={app.id} className="p-3.5 space-y-2 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900">{app.studentName}</div>
                          <div className="text-[11px] font-mono-num text-slate-500">
                            {app.trackingId} · {app.appliedDate}
                          </div>
                        </div>
                        <span
                          className={`inline-block px-2 py-0.5 text-[11px] font-semibold capitalize rounded border shrink-0 ${
                            app.status === 'enrolled'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : app.status === 'rejected'
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {app.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-700">
                        {app.department} · {app.className} ({app.shift} · {app.group})
                      </div>
                      <div className="text-[11px] text-slate-600">
                        {app.guardianName} · <span className="font-mono-num">{app.guardianPhone}</span>
                      </div>
                      {app.enrolledStudentCode && (
                        <div className="text-[11px] font-mono-num text-[#2563eb]">
                          ID: {app.enrolledStudentCode}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setSlipModalApp(app)}
                          className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 border border-slate-300 rounded hover:bg-slate-50"
                        >
                          Slip
                        </button>
                        {canEdit && app.status !== 'enrolled' && app.status !== 'rejected' && (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleApproveEnroll(app.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded disabled:opacity-50"
                            >
                              <UserCheck className="w-3 h-3" />
                              <span>Approve &amp; Enroll</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRejectApplication(app.id)}
                              className="p-1 text-slate-400 hover:text-rose-600"
                              title="Reject Application"
                            >
                              <XCircle className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                        <th className="py-2.5 px-3 font-semibold">Tracking ID</th>
                        <th className="py-2.5 px-3 font-semibold">Applicant</th>
                        <th className="py-2.5 px-3 font-semibold">Applied Class</th>
                        <th className="py-2.5 px-3 font-semibold">Guardian &amp; Phone</th>
                        <th className="py-2.5 px-3 font-semibold">Status</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredApps.map((app) => (
                        <tr key={app.id} className="border-b border-slate-100">
                          <td className="py-2.5 px-3 font-mono-num font-semibold text-slate-900">
                            {app.trackingId}
                            <div className="text-[11px] font-normal text-slate-400">
                              {app.appliedDate}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900">{app.studentName}</div>
                            <div className="text-[11px] text-slate-500">
                              {app.gender} · Prev: {app.previousSchool}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">
                            <div>
                              {app.department} · {app.className}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {app.shift} · {app.group}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="text-slate-800">{app.guardianName}</div>
                            <div className="text-[11px] font-mono-num text-slate-500">
                              {app.guardianPhone}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-block px-2 py-0.5 text-[11px] font-semibold capitalize rounded border ${
                                app.status === 'enrolled'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : app.status === 'rejected'
                                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                                    : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {app.status}
                            </span>
                            {app.enrolledStudentCode && (
                              <div className="text-[11px] font-mono-num text-[#2563eb] mt-0.5">
                                ID: {app.enrolledStudentCode}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setSlipModalApp(app)}
                                className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 border border-slate-300 rounded hover:bg-slate-50"
                              >
                                Slip
                              </button>
                              {canEdit && app.status !== 'enrolled' && app.status !== 'rejected' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleApproveEnroll(app.id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded disabled:opacity-50"
                                  >
                                    <UserCheck className="w-3 h-3" />
                                    <span>Approve &amp; Enroll</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleRejectApplication(app.id)}
                                    className="p-1 text-slate-400 hover:text-rose-600"
                                    title="Reject Application"
                                  >
                                    <XCircle className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                            </div>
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
      ) : admTab === 'apply' ? (
        <form
          onSubmit={handleSubmitApplication}
          className="print:hidden bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5"
        >
          {!admissionConfig.admissionOpen && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              Note: Online Admission window is currently toggled Closed in Admission Settings. Staff can still record manual applications below.
            </div>
          )}
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
            <strong>Intake Notice ({admYear}):</strong> {admissionConfig.notice} · Form Fee:{' '}
            <strong className="font-mono-num">৳{admissionConfig.applicationFee}</strong>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Department</label>
              <select
                value={appDept}
                onChange={(e) => setAppDept(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {masterConfig.departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Class</label>
              <select
                value={appClass}
                onChange={(e) => setAppClass(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {(admissionConfig.openClasses.length
                  ? admissionConfig.openClasses
                  : masterConfig.classes
                ).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Shift</label>
              <select
                value={appShift}
                onChange={(e) => setAppShift(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {masterConfig.shifts.map((sh) => (
                  <option key={sh} value={sh}>
                    {sh}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Group</label>
              <select
                value={appGroup}
                onChange={(e) => setAppGroup(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {masterConfig.groups.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Student Full Name
              </label>
              <input
                type="text"
                required
                value={appName}
                onChange={(e) => setAppName(sanitizeNameOnly(e.target.value))}
                placeholder="Applicant full name"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Gender</label>
              <select
                value={appGender === 'Female' ? 'Female' : 'Male'}
                onChange={(e) => setAppGender(e.target.value as StudentGender)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="Male">Male</option>
                <option value="Female">Female</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Religion</label>
              <select
                value={
                  appReligion === 'Hinduism' ||
                  appReligion === 'Christianity' ||
                  appReligion === 'Buddhism'
                    ? appReligion
                    : 'Islam'
                }
                onChange={(e) => setAppReligion(e.target.value as StudentReligion)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="Islam">Islam</option>
                <option value="Hinduism">Hinduism</option>
                <option value="Christianity">Christianity</option>
                <option value="Buddhism">Buddhism</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Date of Birth</label>
              <input
                type="date"
                value={appDob}
                onChange={(e) => setAppDob(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Guardian Name
              </label>
              <input
                type="text"
                required
                value={appGuardianName}
                onChange={(e) => setAppGuardianName(sanitizeNameOnly(e.target.value))}
                placeholder="Father / Guardian name"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Guardian Phone
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={11}
                required
                value={appGuardianPhone}
                onChange={(e) => setAppGuardianPhone(sanitizePhoneInput(e.target.value))}
                placeholder="017XXXXXXXX"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Previous Institute
              </label>
              <input
                type="text"
                value={appPrevSchool}
                onChange={(e) => setAppPrevSchool(e.target.value)}
                placeholder="Previous school / madrasah"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Present Address
              </label>
              <input
                type="text"
                value={appAddress}
                onChange={(e) => setAppAddress(e.target.value)}
                placeholder="Village / Ward / Upazila"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {(() => {
            const mappedSubjects = (admissionConfig.subjectMappings || []).filter(
              (m) =>
                m.className === appClass &&
                (m.group === appGroup || m.group === 'Common')
            );
            if (mappedSubjects.length === 0) return null;
            return (
              <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 space-y-1.5">
                <div className="text-[11px] font-bold text-[#1e3a8a]">
                  Admission Test Subjects for {appClass} ({appGroup})
                </div>
                <div className="flex flex-wrap gap-2">
                  {mappedSubjects.map((s) => (
                    <span
                      key={s.id}
                      className="px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-[11px] text-slate-800"
                    >
                      <strong>{s.subjects.join(', ')}</strong>
                      {s.group ? ` (${s.group})` : ''} · Full {s.fullMarks} / Pass {s.passMarks}
                    </span>
                  ))}
                </div>
              </div>
            );
          })()}

          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{busy ? 'Submitting...' : 'Submit Application & Generate Tracking Slip'}</span>
          </button>
        </form>
      ) : (
        /* ADMISSION SETTINGS */
        <form
          onSubmit={handleSaveAdmSettings}
          className="print:hidden bg-white border border-slate-200 rounded-xl p-4 sm:p-6 max-w-3xl space-y-5"
        >
          <h2 className="text-sm font-bold text-slate-900">Admission Portal Configuration</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Admission Status
              </label>
              <select
                value={admSettingsDraft.admissionOpen ? 'open' : 'closed'}
                onChange={(e) =>
                  setAdmSettingsDraft({
                    ...admSettingsDraft,
                    admissionOpen: e.target.value === 'open',
                  })
                }
                disabled={!canEdit}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="open">Open for Applications</option>
                <option value="closed">Closed</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Intake Academic Year
              </label>
              <select
                value={admSettingsDraft.academicYear}
                onChange={(e) =>
                  setAdmSettingsDraft({ ...admSettingsDraft, academicYear: e.target.value })
                }
                disabled={!canEdit}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {masterConfig.academicYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Form / Application Fee (৳)
              </label>
              <input
                type="text" inputMode="decimal" data-en-num="dec" lang="en"
                min={0}
                value={admSettingsDraft.applicationFee}
                onChange={(e) =>
                  setAdmSettingsDraft({
                    ...admSettingsDraft,
                    applicationFee: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                disabled={!canEdit}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-2">
              Open Classes for Admission
            </label>
            <div className="flex flex-wrap gap-2">
              {masterConfig.classes.map((cls) => {
                const selected = admSettingsDraft.openClasses.includes(cls);
                return (
                  <button
                    key={cls}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => toggleOpenClass(cls)}
                    className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                      selected
                        ? 'bg-blue-50 border-[#2563eb] text-blue-900 font-semibold'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {cls}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Admission Notice Banner
            </label>
            <textarea
              rows={3}
              value={admSettingsDraft.notice}
              onChange={(e) =>
                setAdmSettingsDraft({ ...admSettingsDraft, notice: e.target.value })
              }
              disabled={!canEdit}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>

          {canEdit && (
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{busy ? 'Saving...' : 'Save Admission Settings'}</span>
            </button>
          )}
        </form>
      )}

      {/* Printable Applicant Slip Modal */}
      {slipModalApp && (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/50 print:bg-white print:static flex items-center justify-center p-3 sm:p-4 print:p-0">
          <div className="ip-anim-modal bg-white border border-slate-300 rounded-xl max-w-lg w-full max-h-[90dvh] overflow-y-auto print:max-h-none print:overflow-visible p-4 sm:p-6 print:p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">{institute.name}</h3>
                <p className="text-xs text-slate-500">Online Admission Tracking Slip</p>
              </div>
              <button
                type="button"
                onClick={() => setSlipModalApp(null)}
                className="print:hidden p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3.5">
              <div>
                <div className="text-[11px] text-slate-500">Tracking ID</div>
                <div className="font-mono-num font-bold text-slate-900">
                  {slipModalApp.trackingId}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Applied Date</div>
                <div className="font-mono-num font-semibold text-slate-900">
                  {slipModalApp.appliedDate}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Applicant Name</div>
                <div className="font-bold text-slate-900">{slipModalApp.studentName}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Status</div>
                <div className="capitalize font-semibold text-[#2563eb]">
                  {slipModalApp.status}
                  {slipModalApp.enrolledStudentCode ? ` (${slipModalApp.enrolledStudentCode})` : ''}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Class Applied</div>
                <div className="text-slate-800">
                  {slipModalApp.department} · {slipModalApp.className} ({slipModalApp.shift})
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Guardian &amp; Phone</div>
                <div className="text-slate-800">
                  {slipModalApp.guardianName} ·{' '}
                  <span className="font-mono-num">{slipModalApp.guardianPhone}</span>
                </div>
              </div>
            </div>

            <div className="print:hidden flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Slip</span>
              </button>
              <button
                type="button"
                onClick={() => setSlipModalApp(null)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
