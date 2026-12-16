import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  GraduationCap,
  HelpCircle,
  Lock,
  Mail,
  MessageCircle,
  Phone,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { createDefaultPlatformLandingConfig } from '../lib/defaults';
import { LanguageToggle, useLanguage } from '../lib/i18n';
import type { PlatformLandingConfig } from '../types/portal';

interface LoginScreenProps {
  loading: boolean;
  error: string | null;
  signedInEmail: string | null;
  landingConfig: PlatformLandingConfig;
  forceInstituteModeKey?: number;
  onRetrySession?: () => Promise<void>;
  onInstituteCredentialLogin: (username: string, password: string) => Promise<void>;
  onGoogleLogin: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

type ContactChannelId = 'linkedin' | 'facebook' | 'youtube' | 'call' | 'whatsapp' | 'mail';

function normalizeExternalUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return '';
}

function normalizeWhatsAppHref(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  let digits = trimmed.replace(/[^\d]/g, '');
  if (!digits) return '';
  // Convert local BD 01XXXXXXXXX to 8801XXXXXXXXX for wa.me links
  if (digits.length === 11 && digits.startsWith('01')) {
    digits = `88${digits}`;
  }
  return `https://wa.me/${digits}`;
}

function normalizeTelHref(raw: string): string {
  const cleaned = raw.trim().replace(/[^\d+]/g, '');
  return cleaned ? `tel:${cleaned}` : '';
}

const LinkedInIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
  </svg>
);

const FacebookIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12 2.04c-5.5 0-10 4.49-10 10.02 0 5 3.66 9.15 8.44 9.9v-7H7.9v-2.9h2.54V9.85c0-2.51 1.49-3.89 3.78-3.89 1.09 0 2.23.19 2.23.19v2.47h-1.26c-1.24 0-1.63.77-1.63 1.56v1.88h2.78l-.45 2.9h-2.33v7a10 10 0 0 0 8.44-9.9c0-5.53-4.5-10.02-10-10.02z" />
  </svg>
);

const YouTubeIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
  </svg>
);

export const LoginScreen: React.FC<LoginScreenProps> = ({
  loading,
  error,
  signedInEmail,
  landingConfig,
  forceInstituteModeKey,
  onRetrySession,
  onInstituteCredentialLogin,
  onGoogleLogin,
  onSignOut,
}) => {
  const { tx } = useLanguage();
  const defaults = createDefaultPlatformLandingConfig();
  const cfg = {
    ...defaults,
    ...landingConfig,
  };

  const [step, setStep] = useState<'gateway' | 'login'>(() => {
    if (typeof window === 'undefined') return 'gateway';
    const params = new URLSearchParams(window.location.search);
    return params.has('admin') && params.get('admin') !== '0' ? 'login' : 'gateway';
  });

  const [mode, setMode] = useState<'institute' | 'superadmin'>(() => {
    if (typeof window === 'undefined') return 'institute';
    const params = new URLSearchParams(window.location.search);
    return params.has('admin') && params.get('admin') !== '0' ? 'superadmin' : 'institute';
  });

  const [selectedChannel, setSelectedChannel] = useState<ContactChannelId | null>(null);
  const [copiedContact, setCopiedContact] = useState(false);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showResetHelp, setShowResetHelp] = useState(false);
  const [bgFailed, setBgFailed] = useState(false);

  const openLoginStep = (nextMode: 'institute' | 'superadmin') => {
    setMode(nextMode);
    setStep('login');
    if (typeof window !== 'undefined') {
      const targetUrl = nextMode === 'superadmin' ? '/?admin=1' : '/';
      window.history.pushState({ loginStep: 'login', loginMode: nextMode }, '', targetUrl);
    }
  };

  const backToGateway = () => {
    setStep('gateway');
    setMode('institute');
    if (typeof window !== 'undefined') {
      window.history.replaceState({ gateway: true }, '', '/');
    }
  };

  const switchToInstituteLogin = () => {
    setMode('institute');
    if (typeof window !== 'undefined') {
      window.history.replaceState({ loginStep: 'login', loginMode: 'institute' }, '', '/');
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePop = (event: PopStateEvent) => {
      const params = new URLSearchParams(window.location.search);
      const hasAdminParam = params.has('admin') && params.get('admin') !== '0';
      if (event.state?.loginStep === 'login') {
        setStep('login');
        setMode(event.state.loginMode === 'superadmin' || hasAdminParam ? 'superadmin' : 'institute');
      } else if (hasAdminParam) {
        setStep('login');
        setMode('superadmin');
      } else {
        setStep('gateway');
        setMode('institute');
      }
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  useEffect(() => {
    if (forceInstituteModeKey && forceInstituteModeKey > 0) {
      setMode('institute');
      setStep('login');
      if (typeof window !== 'undefined' && window.location.search.includes('admin=')) {
        window.history.replaceState({ loginStep: 'login', loginMode: 'institute' }, '', '/');
      }
    }
  }, [forceInstituteModeKey]);

  // Automatically reveal the login form if there is an active error or signed-in Google account prompt
  useEffect(() => {
    if (error || signedInEmail) {
      setStep('login');
    }
  }, [error, signedInEmail]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) return;
    await onInstituteCredentialLogin(username.trim(), password);
  };

  const contactItems: Array<{
    id: ContactChannelId;
    label: string;
    labelBn: string;
    value: string;
    href: string;
    actionLabel: string;
    actionLabelBn: string;
    external?: boolean;
    renderIcon: () => React.ReactNode;
  }> = [
    {
      id: 'linkedin',
      label: 'LinkedIn',
      labelBn: 'লিংকডইন',
      value: cfg.linkedinUrl,
      href: normalizeExternalUrl(cfg.linkedinUrl),
      actionLabel: 'Open LinkedIn',
      actionLabelBn: 'লিংকডইন খুলুন',
      external: true,
      renderIcon: () => <LinkedInIcon className="w-[15px] h-[15px]" />,
    },
    {
      id: 'facebook',
      label: 'Facebook',
      labelBn: 'ফেসবুক',
      value: cfg.facebookUrl,
      href: normalizeExternalUrl(cfg.facebookUrl),
      actionLabel: 'Open Facebook',
      actionLabelBn: 'ফেসবুক খুলুন',
      external: true,
      renderIcon: () => <FacebookIcon className="w-[15px] h-[15px]" />,
    },
    {
      id: 'youtube',
      label: 'YouTube',
      labelBn: 'ইউটিউব',
      value: cfg.youtubeUrl,
      href: normalizeExternalUrl(cfg.youtubeUrl),
      actionLabel: 'Open YouTube',
      actionLabelBn: 'ইউটিউব খুলুন',
      external: true,
      renderIcon: () => <YouTubeIcon className="w-[15px] h-[15px]" />,
    },
    {
      id: 'call',
      label: 'Phone Call',
      labelBn: 'মোবাইল নম্বর',
      value: cfg.phone,
      href: normalizeTelHref(cfg.phone),
      actionLabel: 'Call Now',
      actionLabelBn: 'কল করুন',
      renderIcon: () => <Phone className="w-[15px] h-[15px]" />,
    },
    {
      id: 'whatsapp',
      label: 'WhatsApp',
      labelBn: 'হোয়াটসঅ্যাপ',
      value: cfg.whatsapp,
      href: normalizeWhatsAppHref(cfg.whatsapp),
      actionLabel: 'Chat on WhatsApp',
      actionLabelBn: 'হোয়াটসঅ্যাপে মেসেজ দিন',
      external: true,
      renderIcon: () => <MessageCircle className="w-[15px] h-[15px]" />,
    },
    {
      id: 'mail',
      label: 'Email',
      labelBn: 'ইমেইল',
      value: cfg.email,
      href: cfg.email.trim() ? `mailto:${cfg.email.trim()}` : '',
      actionLabel: 'Send Email',
      actionLabelBn: 'ইমেইল পাঠান',
      renderIcon: () => <Mail className="w-[15px] h-[15px]" />,
    },
  ];

  const activeContact = selectedChannel
    ? contactItems.find((item) => item.id === selectedChannel) || null
    : null;

  const handleCopyContact = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedContact(true);
      setTimeout(() => setCopiedContact(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  return (
    <div className="relative min-h-screen w-full flex items-center justify-center p-3 sm:p-6 overflow-x-hidden overflow-y-auto bg-gradient-to-br from-[#1e3a8a] via-[#1d4ed8] to-[#2563eb]">
      {!bgFailed && (
        <img
          src="/src/assets/images/portal_campus_backdrop_1796277845395.jpg"
          alt="Educational campus backdrop"
          decoding="async"
          fetchPriority="low"
          referrerPolicy="no-referrer"
          onError={() => setBgFailed(true)}
          className="fixed inset-0 w-full h-full object-cover select-none pointer-events-none"
        />
      )}
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-gradient-to-br from-[#0f295c]/45 via-[#163a7a]/35 to-[#1d4ed8]/45 backdrop-blur-[2px] pointer-events-none"
      />

      <main className="relative z-10 w-full max-w-[436px] my-2 sm:my-4">
        <div className="bg-white border border-[#bfdbfe] rounded-xl shadow-[0_18px_36px_rgba(15,23,42,0.22)] p-4 sm:p-6">
          {/* Top Bar inside Card */}
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              {step === 'login' && (
                <button
                  type="button"
                  onClick={backToGateway}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-1 text-xs font-medium text-slate-500 hover:text-[#1e3a8a] transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{tx('Back', 'পিছনে যান')}</span>
                </button>
              )}
            </div>
            <LanguageToggle variant="light" />
          </div>

          {/* Brand Header */}
          <div className="flex flex-col items-center text-center mb-6">
            {cfg.portalLogoDataUrl ? (
              <img
                src={cfg.portalLogoDataUrl}
                alt={cfg.portalTitle}
                className="max-h-14 w-auto object-contain mb-2"
              />
            ) : (
              <div className="flex items-center gap-2.5">
                <img
                  src="/logo.png"
                  alt={cfg.portalTitle || 'Institute Portal'}
                  width={42}
                  height={42}
                  referrerPolicy="no-referrer"
                  className="w-[42px] h-[42px] rounded-[10px] shadow-sm shrink-0 object-cover"
                />
                <span className="text-xl font-bold tracking-tight text-[#0f172a]">
                  {cfg.portalTitle || tx('Institute Portal', 'ইনস্টিটিউট পোর্টাল')}
                </span>
              </div>
            )}
            {cfg.portalLogoDataUrl && (
              <span className="text-lg font-bold tracking-tight text-[#0f172a]">
                {cfg.portalTitle || tx('Institute Portal', 'ইনস্টিটিউট পোর্টাল')}
              </span>
            )}
            <p className="text-xs font-medium text-slate-500 mt-1">
              {cfg.portalSubtitle ||
                tx('Institute Management Software', 'শিক্ষা প্রতিষ্ঠান পরিচালনা সফটওয়্যার')}
            </p>
          </div>

          {step === 'gateway' ? (
            <div key="gateway" className="ip-anim-screen">
              {/* Gateway Welcome Box matching attached HTML screen */}
              <div className="relative border border-[#bfdbfe] rounded-lg bg-white px-4 pt-6 pb-3">
                <div className="absolute -top-[18px] left-4 max-w-[88%] h-[36px] px-5 rounded-md bg-gradient-to-r from-[#1e40af] to-[#2563eb] shadow-sm flex items-center">
                  <span className="text-white text-[13px] font-semibold tracking-tight whitespace-nowrap truncate">
                    {cfg.welcomeBadgeText || tx('Welcome To', 'স্বাগতম')}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => openLoginStep('institute')}
                  className="w-full group flex items-center gap-3.5 p-3 rounded-lg border border-[#dbeafe] bg-[#f8fafc] hover:bg-[#eff6ff] hover:border-[#2563eb] transition-all text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]"
                >
                  <div className="w-11 h-11 rounded-lg bg-gradient-to-b from-[#2563eb] to-[#1e40af] flex items-center justify-center text-white shadow-sm shrink-0">
                    <GraduationCap className="w-[22px] h-[22px]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[14px] font-bold text-[#0f172a] group-hover:text-[#1e3a8a] transition-colors">
                      {tx('Admin / Teacher Login', 'অ্যাডমিন / শিক্ষক লগইন')}
                    </div>
                    <div className="text-xs text-slate-500 truncate mt-0.5">
                      {tx('Access portal management & tools', 'পোর্টাল পরিচালনা ও টুলস ব্যবহার করুন')}
                    </div>
                  </div>
                  <ArrowRight className="w-[18px] h-[18px] text-[#2563eb] shrink-0 group-hover:translate-x-0.5 transition-transform" />
                </button>

                <div className="mt-3 pt-2 flex items-center justify-center gap-1.5 text-xs font-medium text-[#1e3a8a]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#2563eb] shrink-0" />
                  <span>{tx('Secure & encrypted sign-in', 'নিরাপদ ও এনক্রিপ্টেড লগইন')}</span>
                </div>
              </div>

              {/* A PRODUCT OF & Company Brand */}
              {(cfg.productByLabel || cfg.companyName || cfg.companyLogoDataUrl) && (
                <div className="mt-5 flex flex-col items-center text-center">
                  {cfg.productByLabel && (
                    <div className="w-full flex items-center gap-3 mb-2">
                      <div className="h-px flex-1 bg-slate-200" />
                      <span className="text-[10px] font-bold tracking-[0.14em] text-slate-400 uppercase">
                        {cfg.productByLabel}
                      </span>
                      <div className="h-px flex-1 bg-slate-200" />
                    </div>
                  )}
                  {cfg.companyLogoDataUrl && (
                    <img
                      src={cfg.companyLogoDataUrl}
                      alt={cfg.companyName || 'Company Logo'}
                      className="max-h-10 w-auto object-contain mb-1"
                    />
                  )}
                  {cfg.companyName && (
                    <div className="text-xs font-bold tracking-wider text-[#2563eb] uppercase">
                      {cfg.companyName}
                    </div>
                  )}
                </div>
              )}

              {/* 6 Contact / Social Options */}
              <div className="mt-4">
                <p className="text-[11px] text-center text-slate-500 mb-2.5">
                  {tx(
                    'Need portal ID & password? Contact administrator:',
                    'পোর্টাল আইডি ও পাসওয়ার্ডের জন্য অ্যাডমিনের সাথে যোগাযোগ করুন:'
                  )}
                </p>
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  {contactItems.map((item) => {
                    const isSelected = selectedChannel === item.id;
                    const hasValue = Boolean(item.value.trim());
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-label={item.label}
                        title={tx(item.label, item.labelBn)}
                        onClick={() => {
                          setCopiedContact(false);
                          setSelectedChannel((prev) => (prev === item.id ? null : item.id));
                        }}
                        className={`w-10 h-10 sm:w-9 sm:h-9 rounded-lg border flex items-center justify-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] ${
                          isSelected
                            ? 'bg-[#2563eb] border-[#2563eb] text-white shadow-sm'
                            : hasValue
                            ? 'bg-white border-[#bfdbfe] text-[#2563eb] hover:bg-[#eff6ff] hover:border-[#2563eb]'
                            : 'bg-slate-50 border-slate-200 text-slate-400 hover:text-slate-600 hover:border-slate-300'
                        }`}
                      >
                        {item.renderIcon()}
                      </button>
                    );
                  })}
                </div>

                {/* Selected Contact Detail Card */}
                {activeContact && (
                  <div
                    key={activeContact.id}
                    className="ip-anim-toast mt-3 p-3 rounded-lg bg-[#f5f9ff] border border-[#bfdbfe] text-left"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[#0f172a]">
                        <span className="text-[#2563eb]">{activeContact.renderIcon()}</span>
                        <span>{tx(activeContact.label, activeContact.labelBn)}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedChannel(null)}
                        aria-label={tx('Close contact info', 'যোগাযোগ তথ্য বন্ধ করুন')}
                        className="p-0.5 text-slate-400 hover:text-slate-700 rounded"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {activeContact.value.trim() ? (
                      <div className="space-y-2">
                        <div className="text-xs font-medium text-slate-700 break-all bg-white border border-[#dbeafe] rounded-md px-2.5 py-1.5">
                          {activeContact.value}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleCopyContact(activeContact.value)}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#1e3a8a] bg-white border border-[#bfdbfe] hover:bg-[#eff6ff] rounded-md transition-colors"
                          >
                            {copiedContact ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                <span>{tx('Copied', 'কপি হয়েছে')}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>{tx('Copy', 'কপি করুন')}</span>
                              </>
                            )}
                          </button>
                          {activeContact.href && (
                            <a
                              href={activeContact.href}
                              target={activeContact.external ? '_blank' : undefined}
                              rel={activeContact.external ? 'noopener noreferrer' : undefined}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-[#2563eb] to-[#1e3a8a] hover:from-[#1d4ed8] hover:to-[#1e3a8a] rounded-md transition-colors"
                            >
                              <span>{tx(activeContact.actionLabel, activeContact.actionLabelBn)}</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 leading-relaxed">
                        {tx(
                          'Not configured yet. Super Admin can add this contact info from the Admin Console.',
                          'এই মাধ্যমের তথ্য এখনো যোগ করা হয়নি। সুপার অ্যাডমিন কনসোল থেকে এটি যুক্ত করা যাবে।'
                        )}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Gateway Footer */}
              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-center gap-2 text-[11px] text-slate-500 text-center flex-wrap">
                <span>
                  {cfg.copyrightText ||
                    tx(
                      '© 2026 Institute Portal · All rights reserved',
                      '© ২০২৬ ইনস্টিটিউট পোর্টাল · সর্বস্বত্ব সংরক্ষিত'
                    )}
                </span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={() => openLoginStep('superadmin')}
                  className="inline-flex items-center gap-1 text-slate-400 hover:text-[#1e3a8a] transition-colors focus-visible:outline-none focus-visible:underline"
                  title={tx('Admin access', 'অ্যাডমিন প্রবেশ')}
                >
                  <Lock className="w-3 h-3" />
                  <span>Admin</span>
                </button>
              </div>
            </div>
          ) : (
            <div key={`login-${mode}`} className="ip-anim-screen">
              {/* Inner Bordered Login Card with Overlapping Gradient Ribbon */}
              <div className="relative border border-[#bfdbfe] rounded-lg bg-white px-4 pt-7 pb-4 sm:px-5">
                <div className="absolute -top-[18px] left-4 max-w-[88%] h-[36px] px-5 rounded-md bg-gradient-to-r from-[#1e40af] to-[#2563eb] shadow-sm flex items-center">
                  <span className="text-white text-[13px] font-semibold tracking-tight whitespace-nowrap truncate">
                    {mode === 'institute'
                      ? tx('Admin / Teacher Login', 'অ্যাডমিন / শিক্ষক লগইন')
                      : tx('Super Admin', 'সুপার অ্যাডমিন')}
                  </span>
                </div>

                {signedInEmail && (
                  <div className="mb-4 p-3 rounded-lg bg-[#f5f9ff] border border-[#dbeafe] flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-slate-500">
                        {tx('Signed in Google account', 'যুক্ত গুগল অ্যাকাউন্ট')}
                      </div>
                      <div className="text-xs font-semibold text-[#0f172a] truncate">
                        {signedInEmail}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onSignOut}
                      className="text-xs font-semibold text-rose-600 hover:text-rose-700 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:underline"
                    >
                      {tx('Switch Account', 'অ্যাকাউন্ট বদলান')}
                    </button>
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="ip-anim-toast mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 leading-relaxed space-y-2 overflow-hidden break-words [overflow-wrap:anywhere]"
                  >
                    <div className="break-words [overflow-wrap:anywhere]">{error}</div>
                    {onRetrySession && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void onRetrySession()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-[11px] font-semibold text-rose-800 bg-white border border-rose-300 hover:bg-rose-100 rounded-md transition-colors disabled:opacity-60"
                      >
                        <span>{tx('Retry Session', 'পুনরায় চেষ্টা করুন')}</span>
                      </button>
                    )}
                  </div>
                )}

                {mode === 'institute' ? (
                  <form onSubmit={handleSubmit} className="space-y-3.5">
                    <div>
                      <h1 className="text-[19px] font-bold text-[#0f172a] leading-snug">
                        {tx('Welcome back', 'স্বাগতম')}
                      </h1>
                      <p className="text-xs text-slate-500 mt-0.5 mb-3">
                        {tx(
                          'Enter your credentials to access your portal',
                          'পোর্টালে প্রবেশ করতে আপনার ইউজারনেম ও পাসওয়ার্ড দিন'
                        )}
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="portal-username"
                        className="block text-xs font-semibold text-[#0f172a] mb-1.5"
                      >
                        {tx('Username', 'ইউজারনেম')} <span className="text-rose-600">*</span>
                      </label>
                      <div className="flex items-center h-[46px] px-3 rounded-lg border border-[#bfdbfe] bg-white shadow-[0_1px_2px_rgba(18,18,23,0.04)] focus-within:border-[#2563eb] focus-within:ring-2 focus-within:ring-[#2563eb]/20 transition-colors">
                        <User className="w-[17px] h-[17px] text-[#2563eb] shrink-0 mr-2.5" />
                        <input
                          id="portal-username"
                          type="text"
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder={tx('Enter your username', 'আপনার ইউজারনেম লিখুন')}
                          autoComplete="username"
                          required
                          className="flex-1 min-w-0 h-full text-sm text-[#0f172a] placeholder:text-slate-400 bg-transparent focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="portal-password"
                        className="block text-xs font-semibold text-[#0f172a] mb-1.5"
                      >
                        {tx('Password', 'পাসওয়ার্ড')} <span className="text-rose-600">*</span>
                      </label>
                      <div className="flex items-center h-[46px] px-3 rounded-lg border border-[#bfdbfe] bg-white shadow-[0_1px_2px_rgba(18,18,23,0.04)] focus-within:border-[#2563eb] focus-within:ring-2 focus-within:ring-[#2563eb]/20 transition-colors">
                        <Lock className="w-[17px] h-[17px] text-[#2563eb] shrink-0 mr-2.5" />
                        <input
                          id="portal-password"
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={tx('Enter your password', 'আপনার পাসওয়ার্ড লিখুন')}
                          autoComplete="current-password"
                          required
                          className="flex-1 min-w-0 h-full text-sm text-[#0f172a] placeholder:text-slate-400 bg-transparent focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={
                            showPassword
                              ? tx('Hide password', 'পাসওয়ার্ড লুকান')
                              : tx('Show password', 'পাসওয়ার্ড দেখুন')
                          }
                          className="ml-2 p-1 text-slate-500 hover:text-[#2563eb] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] rounded"
                        >
                          {showPassword ? (
                            <EyeOff className="w-[18px] h-[18px]" />
                          ) : (
                            <Eye className="w-[18px] h-[18px]" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => setShowResetHelp((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2563eb] hover:text-[#1e3a8a] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:underline"
                      >
                        <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{tx('Forgot Password?', 'পাসওয়ার্ড ভুলে গেছেন?')}</span>
                      </button>
                    </div>

                    {showResetHelp && (
                      <div className="ip-anim-toast p-2.5 rounded-lg bg-[#f5f9ff] border border-[#dbeafe] text-xs text-slate-600 leading-relaxed">
                        {tx(
                          'Please contact your platform Super Admin or institute administrator to reset or reissue your portal credentials.',
                          'পাসওয়ার্ড রিসেট বা নতুন ইউজারনেম-পাসওয়ার্ড পেতে আপনার সুপার অ্যাডমিন অথবা প্রতিষ্ঠানের প্রশাসকের সাথে যোগাযোগ করুন।'
                        )}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-gradient-to-br from-[#2563eb] to-[#1e3a8a] hover:from-[#1d4ed8] hover:to-[#1e3a8a] active:scale-[0.985] disabled:opacity-60 text-white text-sm font-semibold shadow-sm transition-all flex items-center justify-center gap-2 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] focus-visible:ring-offset-2"
                    >
                      <span>
                        {loading
                          ? tx('Signing In...', 'প্রবেশ করা হচ্ছে...')
                          : tx('Sign In', 'লগইন করুন')}
                      </span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>
                  </form>
                ) : (
                  <div className="space-y-4 pt-1">
                    <div className="text-center">
                      <h1 className="text-[17px] font-bold text-[#0f172a] leading-snug">
                        {tx('Super Admin Login', 'সুপার অ্যাডমিন লগইন')}
                      </h1>
                    </div>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={onGoogleLogin}
                      className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-gradient-to-br from-[#1e40af] to-[#2563eb] hover:from-[#1d4ed8] hover:to-[#1d4ed8] disabled:opacity-60 text-white text-sm font-semibold shadow-sm transition-all flex items-center justify-center gap-2 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb] focus-visible:ring-offset-2"
                    >
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>
                        {loading
                          ? tx('Signing In...', 'প্রবেশ করা হচ্ছে...')
                          : tx('Sign In with Google', 'Google দিয়ে লগইন করুন')}
                      </span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>

                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        onClick={switchToInstituteLogin}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#1e3a8a] transition-colors"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>{tx('Back to Institute Login', 'প্রতিষ্ঠান লগইনে ফিরুন')}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Card Footer */}
              <div className="mt-4 pt-3 border-t border-slate-100 flex flex-col items-center gap-1.5 text-center">
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#1e3a8a]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#2563eb] shrink-0" />
                  <span>{tx('Secure & encrypted sign-in', 'নিরাপদ ও এনক্রিপ্টেড লগইন')}</span>
                </div>
                <div className="flex items-center justify-center gap-2 text-[11px] text-slate-500 flex-wrap">
                  <span>
                    {cfg.copyrightText ||
                      tx(
                        '© 2026 Institute Portal · All rights reserved',
                        '© ২০২৬ ইনস্টিটিউট পোর্টাল · সর্বস্বত্ব সংরক্ষিত'
                      )}
                  </span>
                  {mode === 'institute' && (
                    <>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <button
                        type="button"
                        onClick={() => openLoginStep('superadmin')}
                        className="inline-flex items-center gap-1 text-slate-400 hover:text-[#1e3a8a] transition-colors focus-visible:outline-none focus-visible:underline"
                        title={tx('Admin access', 'অ্যাডমিন প্রবেশ')}
                      >
                        <Lock className="w-3 h-3" />
                        <span>Admin</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
