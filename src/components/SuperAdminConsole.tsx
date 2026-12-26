import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  LogOut,
  Mail,
  MessageCircle,
  Phone,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ALL_PORTAL_MODULES, DEFAULT_ENABLED_MODULES } from '../lib/defaults';
import { LanguageToggle, useLanguage } from '../lib/i18n';
import { compressImageFileToDataUrl } from '../lib/imageUtils';
import {
  hasDigitsInName,
  isValidPhone11,
  sanitizeNameOnly,
  sanitizePhoneInput,
} from '../lib/inputValidation';
import { parseEnglishNumber, sanitizeNumericInput } from '../lib/numericInput';
import {
  createInstituteWithCredentials,
  deleteInstituteRecord,
  listAdminCredentialVault,
  type PlatformLandingConfigInput,
  resetInstituteCredentials,
  savePlatformLandingConfig,
  seedSampleInstitutes,
  updateInstituteAdminControls,
} from '../services/portalService';
import type {
  AdminCredentialVault,
  Institute,
  InstituteType,
  PlatformLandingConfig,
  PortalModuleId,
} from '../types/portal';

interface SuperAdminConsoleProps {
  superAdminUid: string;
  superAdminEmail: string;
  institutes: Institute[];
  loading: boolean;
  landingConfig: PlatformLandingConfig;
  onLandingConfigUpdated: (config: PlatformLandingConfig) => void;
  onRefresh: () => Promise<void>;
  onOpenInstitutePortal: (institute: Institute) => Promise<void>;
  onSignOut: () => Promise<void>;
}

interface IssuedCredentialAlert {
  instituteName: string;
  username: string;
  password: string;
}

export const SuperAdminConsole: React.FC<SuperAdminConsoleProps> = ({
  superAdminUid,
  superAdminEmail,
  institutes,
  loading,
  landingConfig,
  onLandingConfigUpdated,
  onRefresh,
  onOpenInstitutePortal,
  onSignOut,
}) => {
  const { tx } = useLanguage();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | InstituteType>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'suspended'>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [issuedList, setIssuedList] = useState<IssuedCredentialAlert[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Create Institute Modal
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({
    code: '',
    name: '',
    instituteType: 'Combined' as InstituteType,
    address: '',
    email: '',
    phone: '',
    principalName: 'Principal Office',
    planName: 'Standard Annual',
    subscriptionExpiresAt: '2027-12-31',
    studentLimit: '1000',
    smsBalanceMasking: '100',
    smsBalanceNonMasking: '500',
    portalUsername: '',
    portalPassword: '',
    enabledModules: [...DEFAULT_ENABLED_MODULES] as PortalModuleId[],
  });

  // Manage Controls & Core Institute Info Modal
  const [manageTarget, setManageTarget] = useState<Institute | null>(null);
  const [manageForm, setManageForm] = useState({
    code: '',
    name: '',
    nameBn: '',
    email: '',
    phone: '',
    principalName: '',
    district: '',
    upazila: '',
    address: '',
    planName: '',
    subscriptionExpiresAt: '',
    studentLimit: '1000',
    smsBalanceMasking: '0',
    smsBalanceNonMasking: '0',
    instituteType: 'Combined' as InstituteType,
    enabledModules: [] as PortalModuleId[],
  });

  // Reset Credentials Modal
  const [resetTarget, setResetTarget] = useState<Institute | null>(null);
  const [resetUsername, setResetUsername] = useState('');
  const [resetPassword, setResetPassword] = useState('');

  // Inline Delete Confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Super-Admin Credential Vault (view/copy existing passwords without resetting)
  const [vaultMap, setVaultMap] = useState<Record<string, AdminCredentialVault>>({});
  const [revealedPassIds, setRevealedPassIds] = useState<Record<string, boolean>>({});

  const loadVault = useCallback(async () => {
    try {
      const map = await listAdminCredentialVault();
      setVaultMap(map);
    } catch {
      // Non-fatal if vault is empty or still initializing
    }
  }, []);

  useEffect(() => {
    void loadVault();
  }, [loadVault, institutes.length]);

  // Welcome / Gateway & Contact Settings Modal
  const [showLandingModal, setShowLandingModal] = useState(false);

  const hasAnyModalOpen =
    showCreate || Boolean(manageTarget) || Boolean(resetTarget) || showLandingModal;

  useEffect(() => {
    if (typeof window === 'undefined' || !hasAnyModalOpen) return;
    if (!window.history.state?.saModal) {
      window.history.pushState({ ...window.history.state, saConsole: true, saModal: true }, '', window.location.pathname + window.location.search);
    }
    const handlePop = (event: PopStateEvent) => {
      if (!event.state?.saModal) {
        setShowCreate(false);
        setManageTarget(null);
        setResetTarget(null);
        setShowLandingModal(false);
      }
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, [hasAnyModalOpen]);
  const [savingLanding, setSavingLanding] = useState(false);
  const [landingError, setLandingError] = useState<string | null>(null);
  const [landingSuccess, setLandingSuccess] = useState(false);
  const [landingForm, setLandingForm] = useState<PlatformLandingConfigInput>({
    portalTitle: landingConfig.portalTitle,
    portalSubtitle: landingConfig.portalSubtitle,
    welcomeBadgeText: landingConfig.welcomeBadgeText,
    productByLabel: landingConfig.productByLabel,
    companyName: landingConfig.companyName,
    copyrightText: landingConfig.copyrightText,
    portalLogoDataUrl: landingConfig.portalLogoDataUrl,
    companyLogoDataUrl: landingConfig.companyLogoDataUrl,
    phone: landingConfig.phone,
    whatsapp: landingConfig.whatsapp,
    email: landingConfig.email,
    facebookUrl: landingConfig.facebookUrl,
    youtubeUrl: landingConfig.youtubeUrl,
    linkedinUrl: landingConfig.linkedinUrl,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return institutes.filter((inst) => {
      if (typeFilter !== 'ALL' && inst.instituteType !== typeFilter) return false;
      if (statusFilter !== 'ALL' && inst.status !== statusFilter) return false;
      if (!q) return true;
      return (
        inst.name.toLowerCase().includes(q) ||
        inst.code.toLowerCase().includes(q) ||
        inst.portalUsername.toLowerCase().includes(q) ||
        inst.address.toLowerCase().includes(q)
      );
    });
  }, [institutes, search, typeFilter, statusFilter]);

  const metrics = useMemo(() => {
    const active = institutes.filter((i) => i.status === 'active').length;
    const suspended = institutes.filter((i) => i.status === 'suspended').length;
    const totalCapacity = institutes.reduce((acc, i) => acc + (i.studentLimit || 0), 0);
    return { total: institutes.length, active, suspended, totalCapacity };
  }, [institutes]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked in some iframe contexts; ignore silently
    }
  };

  const generatePassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = 'IP-';
    for (let i = 0; i < 6; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  };

  const handleSeedSamples = async () => {
    setSeeding(true);
    setErrorMsg(null);
    try {
      const results = await seedSampleInstitutes(superAdminUid);
      setIssuedList(
        results.map((r) => ({
          instituteName: r.institute.name,
          username: r.institute.portalUsername,
          password: r.issuedPassword,
        }))
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create sample institutes.');
    } finally {
      setSeeding(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (createForm.phone.trim() && !isValidPhone11(createForm.phone)) {
      setErrorMsg(
        tx(
          'Phone number must be exactly 11 digits.',
          'মোবাইল নম্বর অবশ্যই ঠিক ১১ ডিজিটের হতে হবে।'
        )
      );
      return;
    }
    if (hasDigitsInName(createForm.principalName)) {
      setErrorMsg(
        tx(
          'Principal / Head name cannot contain numbers.',
          'প্রিন্সিপাল / প্রধানের নামে কোনো সংখ্যা ব্যবহার করা যাবে না।'
        )
      );
      return;
    }
    const parsedStudentLimit = Math.floor(parseEnglishNumber(createForm.studentLimit, 0));
    if (parsedStudentLimit < 1) {
      setErrorMsg(
        tx(
          'Student limit must be a valid English number (at least 1).',
          'ছাত্র-ছাত্রী সংখ্যা লিমিট অবশ্যই ইংরেজি সংখ্যায় (কমপক্ষে 1) দিতে হবে।'
        )
      );
      return;
    }
    const parsedMasking = Math.max(0, Math.floor(parseEnglishNumber(createForm.smsBalanceMasking, 0)));
    const parsedNonMasking = Math.max(0, Math.floor(parseEnglishNumber(createForm.smsBalanceNonMasking, 0)));
    setBusyId('create');
    try {
      const created = await createInstituteWithCredentials(superAdminUid, {
        ...createForm,
        studentLimit: parsedStudentLimit,
        smsBalanceMasking: parsedMasking,
        smsBalanceNonMasking: parsedNonMasking,
      });
      const issuedPassword = createForm.portalPassword;
      setVaultMap((prev) => ({
        ...prev,
        [created.id]: {
          instituteId: created.id,
          portalUsername: created.portalUsername,
          portalPassword: issuedPassword,
          updatedByUid: superAdminUid,
        },
      }));
      setIssuedList([
        {
          instituteName: created.name,
          username: created.portalUsername,
          password: issuedPassword,
        },
      ]);
      setShowCreate(false);
      setCreateForm({
        code: '',
        name: '',
        instituteType: 'Combined',
        address: '',
        email: '',
        phone: '',
        principalName: 'Principal Office',
        planName: 'Standard Annual',
        subscriptionExpiresAt: '2027-12-31',
        studentLimit: '1000',
        smsBalanceMasking: '100',
        smsBalanceNonMasking: '500',
        portalUsername: '',
        portalPassword: '',
        enabledModules: [...DEFAULT_ENABLED_MODULES],
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create institute.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleStatus = async (inst: Institute) => {
    setBusyId(inst.id);
    setErrorMsg(null);
    try {
      await updateInstituteAdminControls(inst.id, {
        status: inst.status === 'active' ? 'suspended' : 'active',
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update status.');
    } finally {
      setBusyId(null);
    }
  };

  const openManageModal = (inst: Institute) => {
    setManageTarget(inst);
    setManageForm({
      code: inst.code,
      name: inst.name,
      nameBn: inst.nameBn || '',
      email: inst.email,
      phone: inst.phone,
      principalName: inst.principalName,
      district: inst.district || '',
      upazila: inst.upazila || '',
      address: inst.address,
      planName: inst.planName,
      subscriptionExpiresAt: inst.subscriptionExpiresAt,
      studentLimit: String(inst.studentLimit ?? 0),
      smsBalanceMasking: String(inst.smsBalanceMasking ?? 0),
      smsBalanceNonMasking: String(inst.smsBalanceNonMasking ?? 0),
      instituteType: inst.instituteType,
      enabledModules: [...inst.enabledModules],
    });
  };

  const handleSaveManage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manageTarget) return;
    if (manageForm.phone.trim() && !isValidPhone11(manageForm.phone)) {
      setErrorMsg(
        tx(
          'Phone number must be exactly 11 digits.',
          'মোবাইল নম্বর অবশ্যই ঠিক ১১ ডিজিটের হতে হবে।'
        )
      );
      return;
    }
    if (hasDigitsInName(manageForm.principalName)) {
      setErrorMsg(
        tx(
          'Principal / Head name cannot contain numbers.',
          'প্রিন্সিপাল / প্রধানের নামে কোনো সংখ্যা ব্যবহার করা যাবে না।'
        )
      );
      return;
    }
    setBusyId(manageTarget.id);
    setErrorMsg(null);
    try {
      const cleanName = manageForm.name.trim();
      const initials =
        cleanName
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((w) => w[0])
          .join('')
          .toUpperCase() || manageTarget.logoInitials;
      await updateInstituteAdminControls(manageTarget.id, {
        code: manageForm.code.trim() || manageTarget.code,
        name: cleanName || manageTarget.name,
        nameBn: manageForm.nameBn.trim(),
        email: manageForm.email.trim(),
        phone: manageForm.phone.trim(),
        principalName: manageForm.principalName.trim(),
        district: manageForm.district.trim(),
        upazila: manageForm.upazila.trim(),
        address: manageForm.address.trim(),
        logoInitials: manageTarget.logoInitials || initials,
        planName: manageForm.planName,
        subscriptionExpiresAt: manageForm.subscriptionExpiresAt,
        studentLimit: Math.max(0, Math.floor(parseEnglishNumber(manageForm.studentLimit, 0))),
        smsBalanceMasking: Math.max(0, Math.floor(parseEnglishNumber(manageForm.smsBalanceMasking, 0))),
        smsBalanceNonMasking: Math.max(0, Math.floor(parseEnglishNumber(manageForm.smsBalanceNonMasking, 0))),
        instituteType: manageForm.instituteType,
        enabledModules: manageForm.enabledModules,
      });
      setManageTarget(null);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update controls.');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setBusyId(resetTarget.id);
    setErrorMsg(null);
    try {
      await resetInstituteCredentials(superAdminUid, resetTarget, resetUsername, resetPassword);
      const cleanUser = resetUsername.trim().toLowerCase();
      setVaultMap((prev) => ({
        ...prev,
        [resetTarget.id]: {
          instituteId: resetTarget.id,
          portalUsername: cleanUser,
          portalPassword: resetPassword,
          updatedByUid: superAdminUid,
        },
      }));
      setIssuedList([
        {
          instituteName: resetTarget.name,
          username: cleanUser,
          password: resetPassword,
        },
      ]);
      setResetTarget(null);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset credentials.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (instituteId: string) => {
    setBusyId(instituteId);
    setErrorMsg(null);
    try {
      await deleteInstituteRecord(instituteId);
      setConfirmDeleteId(null);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete institute.');
    } finally {
      setBusyId(null);
    }
  };

  const toggleCreateModule = (modId: PortalModuleId) => {
    setCreateForm((prev) => {
      const exists = prev.enabledModules.includes(modId);
      return {
        ...prev,
        enabledModules: exists
          ? prev.enabledModules.filter((m) => m !== modId)
          : [...prev.enabledModules, modId],
      };
    });
  };

  const toggleManageModule = (modId: PortalModuleId) => {
    setManageForm((prev) => {
      const exists = prev.enabledModules.includes(modId);
      return {
        ...prev,
        enabledModules: exists
          ? prev.enabledModules.filter((m) => m !== modId)
          : [...prev.enabledModules, modId],
      };
    });
  };

  const openLandingSettingsModal = () => {
    setLandingForm({
      portalTitle: landingConfig.portalTitle,
      portalSubtitle: landingConfig.portalSubtitle,
      welcomeBadgeText: landingConfig.welcomeBadgeText,
      productByLabel: landingConfig.productByLabel,
      companyName: landingConfig.companyName,
      copyrightText: landingConfig.copyrightText,
      portalLogoDataUrl: landingConfig.portalLogoDataUrl,
      companyLogoDataUrl: landingConfig.companyLogoDataUrl,
      phone: landingConfig.phone,
      whatsapp: landingConfig.whatsapp,
      email: landingConfig.email,
      facebookUrl: landingConfig.facebookUrl,
      youtubeUrl: landingConfig.youtubeUrl,
      linkedinUrl: landingConfig.linkedinUrl,
    });
    setLandingError(null);
    setLandingSuccess(false);
    setShowLandingModal(true);
  };

  const handleLandingLogoUpload = async (
    field: 'portalLogoDataUrl' | 'companyLogoDataUrl',
    file: File | undefined
  ) => {
    if (!file) return;
    setLandingError(null);
    try {
      const compressed = await compressImageFileToDataUrl(file, {
        maxDimension: 220,
        maxChars: 95000,
      });
      setLandingForm((prev) => ({ ...prev, [field]: compressed }));
    } catch (err) {
      setLandingError(err instanceof Error ? err.message : 'Failed to process logo image.');
    }
  };

  const handleSaveLandingSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (landingForm.phone.trim() && !isValidPhone11(landingForm.phone)) {
      setLandingError(
        tx(
          'Phone number must be exactly 11 digits.',
          'মোবাইল নম্বর অবশ্যই ঠিক ১১ ডিজিটের হতে হবে।'
        )
      );
      return;
    }
    setSavingLanding(true);
    setLandingError(null);
    setLandingSuccess(false);
    try {
      const updated = await savePlatformLandingConfig(superAdminUid, landingForm);
      onLandingConfigUpdated(updated);
      setLandingSuccess(true);
      setTimeout(() => {
        setShowLandingModal(false);
        setLandingSuccess(false);
      }, 900);
    } catch (err) {
      setLandingError(err instanceof Error ? err.message : 'Failed to save landing settings.');
    } finally {
      setSavingLanding(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 sm:py-0 sm:h-16 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-6">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 sm:flex-initial">
            <div className="w-9 h-9 rounded-lg bg-[#1e3a8a] text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 truncate">
                {tx('Super Admin Console', 'সুপার অ্যাডমিন কনসোল')}
              </div>
              <div className="text-[11px] sm:text-xs text-slate-500 truncate">{superAdminEmail}</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 flex-wrap justify-end w-full sm:w-auto shrink-0">
            <LanguageToggle variant="light" />
            <button
              type="button"
              onClick={openLandingSettingsModal}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold text-[#1e3a8a] bg-[#eff6ff] border border-[#bfdbfe] hover:bg-[#dbeafe] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Phone className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{tx('Contact & Welcome Page', 'যোগাযোগ ও ওয়েলকাম পেজ')}</span>
              <span className="sm:hidden">{tx('Contact', 'যোগাযোগ')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowCreate(true);
              }}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>{tx('Add Institute', 'প্রতিষ্ঠান যোগ করুন')}</span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{tx('Logout', 'লগআউট')}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-3 sm:px-6 py-5 sm:py-8 space-y-5 sm:space-y-6">
        {/* Issued Credentials Banner */}
        {issuedList.length > 0 && (
          <div className="ip-anim-toast bg-emerald-50 border border-emerald-200 rounded-xl p-5">
            <div className="flex items-start justify-between gap-4 mb-3">
              <div>
                <h3 className="text-sm font-bold text-emerald-950">
                  Portal Credentials Ready — Copy & Share with Client
                </h3>
                <p className="text-xs text-emerald-800 mt-0.5">
                  Passwords are shown only once for security. Save or share these login credentials with the
                  institution authority.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIssuedList([])}
                className="text-emerald-700 hover:text-emerald-950 p-1"
                aria-label="Dismiss credentials banner"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {issuedList.map((item, idx) => (
                <div key={idx} className="bg-white border border-emerald-200 rounded-lg p-3.5 space-y-2">
                  <div className="text-xs font-semibold text-slate-900 truncate">{item.instituteName}</div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Username:</span>
                    <span className="font-mono-num font-semibold text-slate-900">{item.username}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Password:</span>
                    <span className="font-mono-num font-semibold text-emerald-700">{item.password}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        `cred-${idx}`,
                        `Institute: ${item.instituteName}\nUsername: ${item.username}\nPassword: ${item.password}`
                      )
                    }
                    className="w-full py-1.5 px-3 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors inline-flex items-center justify-center gap-1.5"
                  >
                    {copiedKey === `cred-${idx}` ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Login Details</span>
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="ip-anim-toast bg-rose-50 border border-rose-200 rounded-xl p-4 text-xs text-rose-800">
            {errorMsg}
          </div>
        )}

        {/* KPI Metrics Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-500">
              {tx('Registered Institutes', 'নিবন্ধিত প্রতিষ্ঠান')}
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{metrics.total}</div>
            <div className="text-xs text-slate-500 mt-1">
              {tx('All client tenants', 'মোট পোর্টাল সংখ্যা')}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-500">
              {tx('Active Subscriptions', 'সক্রিয় সাবস্ক্রিপশন')}
            </div>
            <div className="text-2xl font-bold text-emerald-600 mt-1 tabular-nums">{metrics.active}</div>
            <div className="text-xs text-slate-500 mt-1">
              {tx('Operational portals', 'চালু পোর্টাল')}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-500">
              {tx('Suspended / Locked', 'স্থগিত / বন্ধ')}
            </div>
            <div className="text-2xl font-bold text-amber-600 mt-1 tabular-nums">{metrics.suspended}</div>
            <div className="text-xs text-slate-500 mt-1">
              {tx('Access restricted', 'প্রবেশ সীমাবদ্ধ')}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-500">
              {tx('Licensed Seat Capacity', 'মোট শিক্ষার্থী কোটা')}
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
              {metrics.totalCapacity.toLocaleString('en-US')}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              {tx('Combined student quota', 'সমন্বিত আসন সংখ্যা')}
            </div>
          </div>
        </div>

        {/* Filters Toolbar */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tx(
                'Search institute name, EIIN/code, or username...',
                'প্রতিষ্ঠানের নাম, কোড বা ইউজারনেম খুঁজুন...'
              )}
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2563eb]/25 focus:border-[#2563eb]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'ALL' | InstituteType)}
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-700"
            >
              <option value="ALL">{tx('All Types', 'সব ধরন')}</option>
              <option value="School">{tx('School', 'স্কুল')}</option>
              <option value="High School">{tx('High School', 'হাই স্কুল')}</option>
              <option value="College">{tx('College', 'কলেজ')}</option>
              <option value="Madrasah">{tx('Madrasah', 'মাদ্রাসা')}</option>
              <option value="Combined">{tx('Combined', 'সমন্বিত')}</option>
            </select>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['ALL', 'active', 'suspended'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors capitalize whitespace-nowrap ${
                    statusFilter === st
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st === 'ALL'
                    ? tx('All', 'সব')
                    : st === 'active'
                      ? tx('Active', 'সক্রিয়')
                      : tx('Suspended', 'স্থগিত')}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Institutes Directory */}
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-3">
            {[1, 2, 3].map((row) => (
              <div key={row} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : institutes.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-2xl mx-auto">
            <div className="w-12 h-12 rounded-xl bg-blue-50 text-[#2563eb] flex items-center justify-center mx-auto mb-4">
              <Building2 className="w-6 h-6" />
            </div>
            <h3 className="text-base font-bold text-slate-900">
              {tx('No client institutes created yet', 'এখনো কোনো প্রতিষ্ঠান তৈরি করা হয়নি')}
            </h3>
            <p className="text-sm text-slate-600 mt-1.5 max-w-md mx-auto leading-relaxed">
              {tx(
                'Add your first client school, college, or madrasah—or load starter sample institutions to test multi-tenant portals immediately.',
                'আপনার প্রথম স্কুল, কলেজ বা মাদ্রাসা যোগ করুন—অথবা পরীক্ষা করার জন্য নমুনা প্রতিষ্ঠান লোড করুন।'
              )}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setCreateForm((prev) => ({ ...prev, portalPassword: generatePassword() }));
                  setShowCreate(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>{tx('Create First Institute', 'প্রথম প্রতিষ্ঠান তৈরি করুন')}</span>
              </button>
              <button
                type="button"
                disabled={seeding}
                onClick={handleSeedSamples}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 rounded-lg transition-colors"
              >
                <Database className="w-4 h-4" />
                <span>
                  {seeding
                    ? tx('Creating Samples...', 'নমুনা তৈরি হচ্ছে...')
                    : tx('Seed 3 Sample Institutes', '৩টি নমুনা প্রতিষ্ঠান যোগ করুন')}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {/* Mobile Card View */}
            <div className="md:hidden divide-y divide-slate-200">
              {filtered.map((inst) => (
                <div key={inst.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 font-bold text-xs flex items-center justify-center shrink-0">
                        {inst.logoInitials}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-slate-900 break-words">{inst.name}</div>
                        <div className="text-xs text-slate-500">
                          ID: <span className="font-mono-num">{inst.code}</span> · {inst.instituteType}
                        </div>
                      </div>
                    </div>
                    {inst.status === 'active' ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{tx('Active', 'সক্রিয়')}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 shrink-0">
                        <Ban className="w-3.5 h-3.5" />
                        <span>{tx('Suspended', 'স্থগিত')}</span>
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 border border-slate-200/80 rounded-lg p-2.5">
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-500">{tx('Username / Key', 'ইউজারনেম ও পাসওয়ার্ড')}</div>
                      <div className="font-mono-num font-semibold text-slate-800 truncate">{inst.portalUsername}</div>
                      {vaultMap[inst.id]?.portalPassword && (
                        <div className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                          <span className="font-mono-num bg-white px-1.5 py-0.5 rounded border border-slate-200">
                            {revealedPassIds[inst.id] ? vaultMap[inst.id].portalPassword : '••••••'}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedPassIds((prev) => ({
                                ...prev,
                                [inst.id]: !prev[inst.id],
                              }))
                            }
                            className="p-1 text-slate-500 hover:text-[#2563eb]"
                            aria-label="Toggle password"
                          >
                            {revealedPassIds[inst.id] ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void copyText(
                                `row-${inst.id}`,
                                `Username: ${inst.portalUsername}\nPassword: ${vaultMap[inst.id].portalPassword}`
                              )
                            }
                            className="p-1 text-slate-500 hover:text-[#2563eb]"
                            aria-label="Copy credentials"
                          >
                            {copiedKey === `row-${inst.id}` ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 text-right">
                      <div className="text-[11px] text-slate-500">{inst.planName}</div>
                      <div className="font-mono-num text-slate-800 font-medium">Exp: {inst.subscriptionExpiresAt}</div>
                      <div className="text-[11px] text-slate-500 font-mono-num">
                        Cap {inst.studentLimit} · M:{inst.smsBalanceMasking} NM:{inst.smsBalanceNonMasking}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => onOpenInstitutePortal(inst)}
                      className="flex-1 min-w-[120px] min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{tx('Open Portal', 'পোর্টাল খুলুন')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openManageModal(inst)}
                      className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1"
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      <span>{tx('Manage', 'নিয়ন্ত্রণ')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResetTarget(inst);
                        setResetUsername(inst.portalUsername);
                        setResetPassword('');
                      }}
                      className="min-h-[38px] px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-100 rounded-lg"
                      title="Keys"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busyId === inst.id}
                      onClick={() => handleToggleStatus(inst)}
                      className={`min-h-[38px] px-2.5 py-1.5 text-xs font-medium border rounded-lg ${
                        inst.status === 'active'
                          ? 'text-amber-700 border-amber-200 hover:bg-amber-50'
                          : 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                      }`}
                    >
                      {inst.status === 'active' ? 'Suspend' : 'Activate'}
                    </button>
                    {confirmDeleteId === inst.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={busyId === inst.id}
                          onClick={() => handleDelete(inst.id)}
                          className="min-h-[38px] px-2.5 py-1 text-xs font-semibold text-white bg-rose-600 rounded-lg"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[38px] px-2 py-1 text-xs text-slate-600"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(inst.id)}
                        className="min-h-[38px] px-2.5 py-1.5 text-rose-600 border border-slate-200 rounded-lg"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {filtered.length === 0 && (
                <div className="py-8 text-center text-xs text-slate-500">
                  No institutes match your current filter.
                </div>
              )}
            </div>

            {/* Desktop Table View */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">{tx('Institute', 'প্রতিষ্ঠান')}</th>
                    <th className="py-3 px-4">{tx('Type', 'ধরন')}</th>
                    <th className="py-3 px-4">{tx('Portal Credentials', 'লগইন তথ্য')}</th>
                    <th className="py-3 px-4">{tx('Plan & Expiry', 'প্যাকেজ ও মেয়াদ')}</th>
                    <th className="py-3 px-4 text-right">{tx('SMS Credits', 'এসএমএস ব্যালেন্স')}</th>
                    <th className="py-3 px-4">{tx('Status', 'অবস্থা')}</th>
                    <th className="py-3 px-4 text-right">{tx('Actions', 'কার্যক্রম')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {filtered.map((inst) => (
                    <tr key={inst.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 font-bold text-xs flex items-center justify-center shrink-0">
                            {inst.logoInitials}
                          </div>
                          <div>
                            <div className="font-semibold text-slate-900">{inst.name}</div>
                            <div className="text-xs text-slate-500">
                              ID: <span className="font-mono-num">{inst.code}</span>
                              {inst.address ? ` · ${inst.address}` : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {inst.instituteType}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-mono-num text-xs font-semibold text-slate-800">
                          {inst.portalUsername}
                        </div>
                        {vaultMap[inst.id]?.portalPassword && (
                          <div className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                            <span className="font-mono-num bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                              {revealedPassIds[inst.id]
                                ? vaultMap[inst.id].portalPassword
                                : '••••••••'}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedPassIds((prev) => ({
                                  ...prev,
                                  [inst.id]: !prev[inst.id],
                                }))
                              }
                              title={revealedPassIds[inst.id] ? 'Hide Password' : 'Show Password'}
                              className="p-0.5 text-slate-500 hover:text-[#2563eb]"
                            >
                              {revealedPassIds[inst.id] ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void copyText(
                                  `row-${inst.id}`,
                                  `Username: ${inst.portalUsername}\nPassword: ${vaultMap[inst.id].portalPassword}`
                                )
                              }
                              title="Copy Username & Password"
                              className="p-0.5 text-slate-500 hover:text-[#2563eb]"
                            >
                              {copiedKey === `row-${inst.id}` ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-xs font-medium text-slate-800">{inst.planName}</div>
                        <div className="text-xs text-slate-500 font-mono-num">
                          Exp: {inst.subscriptionExpiresAt} · Cap {inst.studentLimit}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-num text-xs text-slate-700 whitespace-nowrap">
                        M: {inst.smsBalanceMasking} · NM: {inst.smsBalanceNonMasking}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {inst.status === 'active' ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{tx('Active', 'সক্রিয়')}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700">
                            <Ban className="w-3.5 h-3.5" />
                            <span>{tx('Suspended', 'স্থগিত')}</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenInstitutePortal(inst)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-md transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>{tx('Open Portal', 'পোর্টাল খুলুন')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openManageModal(inst)}
                            title="Modules, Plan & SMS"
                            className="p-1.5 text-slate-600 hover:text-slate-900 border border-slate-200 hover:bg-slate-100 rounded-md transition-colors"
                          >
                            <Settings2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(inst);
                              setResetUsername(inst.portalUsername);
                              setResetPassword('');
                            }}
                            title="View or Change Username & Password"
                            className="p-1.5 text-slate-600 hover:text-slate-900 border border-slate-200 hover:bg-slate-100 rounded-md transition-colors"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={busyId === inst.id}
                            onClick={() => handleToggleStatus(inst)}
                            className={`px-2.5 py-1.5 text-xs font-medium border rounded-md transition-colors ${
                              inst.status === 'active'
                                ? 'text-amber-700 border-amber-200 hover:bg-amber-50'
                                : 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                            }`}
                          >
                            {inst.status === 'active' ? 'Suspend' : 'Activate'}
                          </button>
                          {confirmDeleteId === inst.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busyId === inst.id}
                                onClick={() => handleDelete(inst.id)}
                                className="px-2 py-1 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(inst.id)}
                              title="Delete Institute"
                              className="p-1.5 text-rose-600 hover:bg-rose-50 border border-slate-200 rounded-md transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-xs text-slate-500">
                        No institutes match your current filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* Create Institute Modal */}
      {showCreate && (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="ip-anim-modal bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-5">
              <div>
                <h2 className="text-base font-bold text-slate-900">Register Client Institute</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Create a new tenant workspace and issue login credentials.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">EIIN / Institute Code *</label>
                  <input
                    type="text"
                    required
                    value={createForm.code}
                    onChange={(e) => setCreateForm({ ...createForm, code: e.target.value })}
                    placeholder="e.g. 10199"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Institute Name *</label>
                  <input
                    type="text"
                    required
                    value={createForm.name}
                    onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                    placeholder="e.g. Fozumiar Hat High School and College"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Institute Type *</label>
                  <select
                    value={createForm.instituteType}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, instituteType: e.target.value as InstituteType })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="School">School</option>
                    <option value="High School">High School</option>
                    <option value="College">College (HSC/BMT/Honours/Masters)</option>
                    <option value="Madrasah">Madrasah (Dakhil/Alim/Mohila)</option>
                    <option value="Combined">Combined (School + College)</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
                  <input
                    type="text"
                    value={createForm.address}
                    onChange={(e) => setCreateForm({ ...createForm, address: e.target.value })}
                    placeholder="Upazila, District"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Contact Email</label>
                  <input
                    type="email"
                    value={createForm.email}
                    onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                    placeholder="office@institute.edu"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={11}
                    value={createForm.phone}
                    onChange={(e) => setCreateForm({ ...createForm, phone: sanitizePhoneInput(e.target.value) })}
                    placeholder="01XXXXXXXXX"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Principal / Head</label>
                  <input
                    type="text"
                    value={createForm.principalName}
                    onChange={(e) => setCreateForm({ ...createForm, principalName: sanitizeNameOnly(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {/* Portal Credentials */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="text-xs font-bold text-slate-800">Issued Portal Login Credentials</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Portal Username *
                    </label>
                    <input
                      type="text"
                      required
                      pattern="^[a-zA-Z0-9_.\-]+$"
                      minLength={3}
                      value={createForm.portalUsername}
                      onChange={(e) =>
                        setCreateForm({ ...createForm, portalUsername: e.target.value })
                      }
                      placeholder="e.g. fozumiarhat.hsc"
                      className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Portal Password *
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        minLength={6}
                        value={createForm.portalPassword}
                        onChange={(e) =>
                          setCreateForm({ ...createForm, portalPassword: e.target.value })
                        }
                        placeholder={tx('Enter custom password (min 6 chars)', 'পছন্দমতো পাসওয়ার্ড লিখুন')}
                        className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg bg-white"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setCreateForm({ ...createForm, portalPassword: generatePassword() })
                        }
                        className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 whitespace-nowrap"
                      >
                        Generate
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Subscription & SMS */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Plan Name</label>
                  <input
                    type="text"
                    required
                    value={createForm.planName}
                    onChange={(e) => setCreateForm({ ...createForm, planName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Expires On</label>
                  <input
                    type="date"
                    required
                    value={createForm.subscriptionExpiresAt}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, subscriptionExpiresAt: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Student Limit</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    data-en-num="int"
                    lang="en"
                    required
                    placeholder="e.g. 1000"
                    value={createForm.studentLimit}
                    onChange={(e) =>
                      setCreateForm({
                        ...createForm,
                        studentLimit: sanitizeNumericInput(e.target.value, { allowDecimal: false }),
                      })
                    }
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Non-Masking SMS</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    data-en-num="int"
                    lang="en"
                    required
                    placeholder="e.g. 500"
                    value={createForm.smsBalanceNonMasking}
                    onChange={(e) =>
                      setCreateForm({
                        ...createForm,
                        smsBalanceNonMasking: sanitizeNumericInput(e.target.value, { allowDecimal: false }),
                      })
                    }
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {/* Module Permissions */}
              <div>
                <div className="text-xs font-semibold text-slate-700 mb-2">
                  Enabled Package Modules
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {ALL_PORTAL_MODULES.map((mod) => {
                    const checked = createForm.enabledModules.includes(mod.id);
                    return (
                      <label
                        key={mod.id}
                        className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'border-[#2563eb] bg-blue-50/50 text-slate-900'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCreateModule(mod.id)}
                          className="accent-[#2563eb]"
                        />
                        <span className="font-medium truncate">{mod.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === 'create'}
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-60 rounded-lg"
                >
                  {busyId === 'create' ? 'Creating...' : 'Create Institute & Issue Credentials'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manage Institute Identity / Subscription / Modules / SMS Modal */}
      {manageTarget && (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="ip-anim-modal bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-5">
              <div>
                <h2 className="text-base font-bold text-slate-900">{manageTarget.name}</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {tx(
                    'Super Admin control: locked institute identity, subscription quota, SMS balance, and modules',
                    'সুপার অ্যাডমিন নিয়ন্ত্রণ: প্রতিষ্ঠানের মূল নিবন্ধিত তথ্য, মেয়াদ, এসএমএস ও মডিউল'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManageTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveManage} className="space-y-4">
              {/* Locked Institute Core Identity (Editable Only Here by Super Admin) */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="text-xs font-bold text-slate-800">
                  {tx('Core Institute Profile (Super Admin Only)', 'প্রতিষ্ঠানের মূল তথ্য (শুধুমাত্র সুপার অ্যাডমিন)')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tx('Institute ID', 'প্রতিষ্ঠান আইডি')}
                    </label>
                    <input
                      type="text"
                      required
                      value={manageForm.code}
                      onChange={(e) => setManageForm({ ...manageForm, code: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tx('Institute Name (English)', 'প্রতিষ্ঠানের নাম (ইংরেজি)')}
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={manageForm.name}
                      onChange={(e) => setManageForm({ ...manageForm, name: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tx('Email', 'ইমেইল')}
                    </label>
                    <input
                      type="email"
                      value={manageForm.email}
                      onChange={(e) => setManageForm({ ...manageForm, email: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tx('Phone', 'মোবাইল নম্বর')}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={11}
                      value={manageForm.phone}
                      onChange={(e) => setManageForm({ ...manageForm, phone: sanitizePhoneInput(e.target.value) })}
                      placeholder="01XXXXXXXXX"
                      className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tx('Principal / Head', 'প্রিন্সিপাল / মুহতামিম')}
                    </label>
                    <input
                      type="text"
                      value={manageForm.principalName}
                      onChange={(e) =>
                        setManageForm({ ...manageForm, principalName: sanitizeNameOnly(e.target.value) })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tx('Name (Bangla)', 'নাম (বাংলা)')}
                    </label>
                    <input
                      type="text"
                      value={manageForm.nameBn}
                      onChange={(e) => setManageForm({ ...manageForm, nameBn: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tx('District', 'জেলা')}
                    </label>
                    <input
                      type="text"
                      value={manageForm.district}
                      onChange={(e) => setManageForm({ ...manageForm, district: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tx('Upazila', 'উপজেলা')}
                    </label>
                    <input
                      type="text"
                      value={manageForm.upazila}
                      onChange={(e) => setManageForm({ ...manageForm, upazila: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tx('Address', 'ঠিকানা')}
                    </label>
                    <input
                      type="text"
                      value={manageForm.address}
                      onChange={(e) => setManageForm({ ...manageForm, address: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Plan Name</label>
                  <input
                    type="text"
                    required
                    value={manageForm.planName}
                    onChange={(e) => setManageForm({ ...manageForm, planName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Expiry Date</label>
                  <input
                    type="date"
                    required
                    value={manageForm.subscriptionExpiresAt}
                    onChange={(e) =>
                      setManageForm({ ...manageForm, subscriptionExpiresAt: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Student Limit</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    data-en-num="int"
                    lang="en"
                    required
                    placeholder="e.g. 1000"
                    value={manageForm.studentLimit}
                    onChange={(e) =>
                      setManageForm({
                        ...manageForm,
                        studentLimit: sanitizeNumericInput(e.target.value, { allowDecimal: false }),
                      })
                    }
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Institute Type</label>
                  <select
                    value={manageForm.instituteType}
                    onChange={(e) =>
                      setManageForm({
                        ...manageForm,
                        instituteType: e.target.value as InstituteType,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="School">School</option>
                    <option value="High School">High School</option>
                    <option value="College">College</option>
                    <option value="Madrasah">Madrasah</option>
                    <option value="Combined">Combined</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    SMS Balance (Masking)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    data-en-num="int"
                    lang="en"
                    required
                    placeholder="e.g. 0"
                    value={manageForm.smsBalanceMasking}
                    onChange={(e) =>
                      setManageForm({
                        ...manageForm,
                        smsBalanceMasking: sanitizeNumericInput(e.target.value, { allowDecimal: false }),
                      })
                    }
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    SMS Balance (Non-Masking)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    data-en-num="int"
                    lang="en"
                    required
                    placeholder="e.g. 500"
                    value={manageForm.smsBalanceNonMasking}
                    onChange={(e) =>
                      setManageForm({
                        ...manageForm,
                        smsBalanceNonMasking: sanitizeNumericInput(e.target.value, { allowDecimal: false }),
                      })
                    }
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-700 mb-2">Allowed Portal Modules</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ALL_PORTAL_MODULES.map((mod) => {
                    const checked = manageForm.enabledModules.includes(mod.id);
                    return (
                      <label
                        key={mod.id}
                        className={`flex items-center gap-2 p-2.5 rounded-lg border text-xs cursor-pointer ${
                          checked
                            ? 'border-[#2563eb] bg-blue-50/50 text-slate-900'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleManageModule(mod.id)}
                          className="accent-[#2563eb]"
                        />
                        <span className="font-medium truncate">{mod.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setManageTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === manageTarget.id}
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-60 rounded-lg"
                >
                  {busyId === manageTarget.id ? 'Saving...' : 'Save Controls'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Credentials Modal */}
      {resetTarget && (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="ip-anim-modal bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {tx('Portal Credentials', 'পোর্টাল লগইন তথ্য')}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">{resetTarget.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {vaultMap[resetTarget.id]?.portalPassword && (
              <div className="mb-4 p-3.5 rounded-xl bg-[#f5f9ff] border border-[#dbeafe] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#1e3a8a]">
                    {tx('Current Active Credentials', 'বর্তমান সক্রিয় ইউজারনেম ও পাসওয়ার্ড')}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(
                        `modal-${resetTarget.id}`,
                        `Institute: ${resetTarget.name}\nUsername: ${resetTarget.portalUsername}\nPassword: ${vaultMap[resetTarget.id].portalPassword}`
                      )
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#1e3a8a] bg-white border border-[#bfdbfe] rounded-md hover:bg-[#eff6ff]"
                  >
                    {copiedKey === `modal-${resetTarget.id}` ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span>{tx('Copied', 'কপি হয়েছে')}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>{tx('Copy', 'কপি')}</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="text-xs text-slate-700 flex items-center justify-between">
                  <span className="text-slate-500">Username:</span>
                  <span className="font-mono-num font-semibold">{resetTarget.portalUsername}</span>
                </div>
                <div className="text-xs text-slate-700 flex items-center justify-between">
                  <span className="text-slate-500">Password:</span>
                  <span className="font-mono-num font-semibold text-emerald-800">
                    {vaultMap[resetTarget.id].portalPassword}
                  </span>
                </div>
              </div>
            )}

            <form onSubmit={handleResetSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Portal Username</label>
                <input
                  type="text"
                  required
                  pattern="^[a-zA-Z0-9_.\-]+$"
                  minLength={3}
                  value={resetUsername}
                  onChange={(e) => setResetUsername(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {tx('New Password (Set Custom or Generate)', 'নতুন পাসওয়ার্ড (নিজে লিখুন বা Generate করুন)')}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    minLength={6}
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    placeholder={tx('Enter custom password (min 6 chars)', 'পছন্দমতো পাসওয়ার্ড লিখুন')}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => setResetPassword(generatePassword())}
                    className="px-3 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    Generate
                  </button>
                </div>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                {tx(
                  'Existing password stays unchanged unless you enter a new password and click Save.',
                  'আপনি নতুন পাসওয়ার্ড লিখে সেভ না করা পর্যন্ত আগের পাসওয়ার্ড অপরিবর্তিত থাকবে।'
                )}
              </p>
              <div className="pt-2 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === resetTarget.id}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
                >
                  {busyId === resetTarget.id ? 'Updating...' : 'Save New Credentials'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Welcome Screen & Contact Settings Modal */}
      {showLandingModal && (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="ip-anim-modal bg-white border border-slate-200 rounded-2xl max-w-2xl w-full p-6 my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-5">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {tx('Welcome Screen & Contact Settings', 'ওয়েলকাম স্ক্রিন ও যোগাযোগ সেটিংস')}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {tx(
                    'Control the phone number, WhatsApp, email, social links, and branding shown on the initial gateway screen.',
                    'প্রথম প্রবেশের ওয়েলকাম স্ক্রিনে দেখানো মোবাইল নম্বর, হোয়াটসঅ্যাপ, ইমেইল, সোশ্যাল লিঙ্ক ও ব্র্যান্ডিং এখান থেকে নিয়ন্ত্রণ করুন।'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLandingModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {landingError && (
              <div className="ip-anim-toast mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
                {landingError}
              </div>
            )}

            {landingSuccess && (
              <div className="ip-anim-toast mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{tx('Welcome screen settings saved!', 'ওয়েলকাম স্ক্রিন সেটিংস সংরক্ষিত হয়েছে!')}</span>
              </div>
            )}

            <form onSubmit={handleSaveLandingSettings} className="space-y-5">
              {/* Contact Channels */}
              <div className="bg-[#f8fafc] border border-[#dbeafe] rounded-xl p-4 space-y-3">
                <div className="text-xs font-bold text-[#1e3a8a] uppercase tracking-wider">
                  {tx('Contact & Social Options (Shown on Welcome Screen)', 'যোগাযোগ ও সোশ্যাল অপশন (ওয়েলকাম স্ক্রিনে দেখাবে)')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1">
                      <Phone className="w-3.5 h-3.5 text-[#2563eb]" />
                      <span>{tx('Phone Number (Call)', 'মোবাইল নম্বর (কল)')}</span>
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={11}
                      value={landingForm.phone}
                      onChange={(e) => setLandingForm((prev) => ({ ...prev, phone: sanitizePhoneInput(e.target.value) }))}
                      placeholder="01XXXXXXXXX"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1">
                      <MessageCircle className="w-3.5 h-3.5 text-[#2563eb]" />
                      <span>{tx('WhatsApp Number or Link', 'হোয়াটসঅ্যাপ নম্বর বা লিঙ্ক')}</span>
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={landingForm.whatsapp}
                      onChange={(e) => setLandingForm((prev) => ({ ...prev, whatsapp: e.target.value }))}
                      placeholder="01700000000 or https://wa.me/..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1">
                      <Mail className="w-3.5 h-3.5 text-[#2563eb]" />
                      <span>{tx('Email Address', 'ইমেইল ঠিকানা')}</span>
                    </label>
                    <input
                      type="email"
                      maxLength={160}
                      value={landingForm.email}
                      onChange={(e) => setLandingForm((prev) => ({ ...prev, email: e.target.value }))}
                      placeholder="support@yourdomain.com"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1">
                      <Globe className="w-3.5 h-3.5 text-[#2563eb]" />
                      <span>{tx('Facebook Page / Profile Link', 'ফেসবুক পেজ / আইডি লিঙ্ক')}</span>
                    </label>
                    <input
                      type="text"
                      maxLength={240}
                      value={landingForm.facebookUrl}
                      onChange={(e) => setLandingForm((prev) => ({ ...prev, facebookUrl: e.target.value }))}
                      placeholder="https://facebook.com/yourpage"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1">
                      <Globe className="w-3.5 h-3.5 text-[#2563eb]" />
                      <span>{tx('YouTube Channel Link', 'ইউটিউব চ্যানেল লিঙ্ক')}</span>
                    </label>
                    <input
                      type="text"
                      maxLength={240}
                      value={landingForm.youtubeUrl}
                      onChange={(e) => setLandingForm((prev) => ({ ...prev, youtubeUrl: e.target.value }))}
                      placeholder="https://youtube.com/@yourchannel"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1">
                      <Globe className="w-3.5 h-3.5 text-[#2563eb]" />
                      <span>{tx('LinkedIn Profile / Page Link', 'লিংকডইন লিঙ্ক')}</span>
                    </label>
                    <input
                      type="text"
                      maxLength={240}
                      value={landingForm.linkedinUrl}
                      onChange={(e) => setLandingForm((prev) => ({ ...prev, linkedinUrl: e.target.value }))}
                      placeholder="https://linkedin.com/company/..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                </div>
              </div>

              {/* Welcome Screen Branding */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  {tx('Welcome Screen Text & Branding', 'ওয়েলকাম স্ক্রিনের লেখা ও ব্র্যান্ডিং')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tx('Portal Title', 'পোর্টালের নাম')} *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={landingForm.portalTitle}
                      onChange={(e) => setLandingForm((prev) => ({ ...prev, portalTitle: e.target.value }))}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tx('Portal Subtitle', 'সাব-টাইটেল')}
                    </label>
                    <input
                      type="text"
                      maxLength={160}
                      value={landingForm.portalSubtitle}
                      onChange={(e) => setLandingForm((prev) => ({ ...prev, portalSubtitle: e.target.value }))}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tx('Welcome Ribbon Badge', 'ওয়েলকাম ব্যাজ লেখা')} *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={60}
                      value={landingForm.welcomeBadgeText}
                      onChange={(e) =>
                        setLandingForm((prev) => ({ ...prev, welcomeBadgeText: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tx('Product By Label', 'প্রোডাক্ট লেবেল')}
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={landingForm.productByLabel}
                      onChange={(e) => setLandingForm((prev) => ({ ...prev, productByLabel: e.target.value }))}
                      placeholder="A PRODUCT OF"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tx('Company / Brand Name', 'কোম্পানি / ব্র্যান্ডের নাম')}
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={landingForm.companyName}
                      onChange={(e) => setLandingForm((prev) => ({ ...prev, companyName: e.target.value }))}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {tx('Copyright Text', 'কপিরাইট লেখা')}
                    </label>
                    <input
                      type="text"
                      maxLength={160}
                      value={landingForm.copyrightText}
                      onChange={(e) => setLandingForm((prev) => ({ ...prev, copyrightText: e.target.value }))}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                </div>

                {/* Optional Logos */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2">
                  <div className="p-3 rounded-lg border border-slate-200 bg-white space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700">
                        {tx('Portal Top Logo (Optional)', 'পোর্টাল লোগো (ঐচ্ছিক)')}
                      </span>
                      {landingForm.portalLogoDataUrl && (
                        <button
                          type="button"
                          onClick={() => setLandingForm((prev) => ({ ...prev, portalLogoDataUrl: '' }))}
                          className="text-[11px] text-rose-600 hover:underline"
                        >
                          {tx('Remove', 'মুছুন')}
                        </button>
                      )}
                    </div>
                    {landingForm.portalLogoDataUrl && (
                      <img
                        src={landingForm.portalLogoDataUrl}
                        alt="Portal Logo Preview"
                        className="h-10 w-auto object-contain rounded border border-slate-100 p-1"
                      />
                    )}
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{tx('Upload Logo', 'লোগো আপলোড')}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => void handleLandingLogoUpload('portalLogoDataUrl', e.target.files?.[0])}
                      />
                    </label>
                  </div>

                  <div className="p-3 rounded-lg border border-slate-200 bg-white space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700">
                        {tx('Company Brand Logo (Optional)', 'কোম্পানি লোগো (ঐচ্ছিক)')}
                      </span>
                      {landingForm.companyLogoDataUrl && (
                        <button
                          type="button"
                          onClick={() => setLandingForm((prev) => ({ ...prev, companyLogoDataUrl: '' }))}
                          className="text-[11px] text-rose-600 hover:underline"
                        >
                          {tx('Remove', 'মুছুন')}
                        </button>
                      )}
                    </div>
                    {landingForm.companyLogoDataUrl && (
                      <img
                        src={landingForm.companyLogoDataUrl}
                        alt="Company Logo Preview"
                        className="h-10 w-auto object-contain rounded border border-slate-100 p-1"
                      />
                    )}
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{tx('Upload Logo', 'লোগো আপলোড')}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) =>
                          void handleLandingLogoUpload('companyLogoDataUrl', e.target.files?.[0])
                        }
                      />
                    </label>
                  </div>
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowLandingModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  {tx('Cancel', 'বাতিল')}
                </button>
                <button
                  type="submit"
                  disabled={savingLanding}
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] disabled:opacity-60 rounded-lg"
                >
                  {savingLanding
                    ? tx('Saving...', 'সংরক্ষণ হচ্ছে...')
                    : tx('Save Settings', 'সংরক্ষণ করুন')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
