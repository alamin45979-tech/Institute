import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  Network,
  Plus,
  Printer,
  Receipt,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import {
  hasDigitsInName,
  isValidPhone11,
  sanitizeNameOnly,
  sanitizePhoneInput,
} from '../lib/inputValidation';
import { saveFeeConfigMeta } from '../services/financeService';
import {
  deletePublicLink,
  getPublicLinkBySlug,
  listPublicSubmissions,
  syncPublicLink,
  updatePublicSubmissionStatus,
} from '../services/publicLinkService';
import type {
  FeeConfigPayload,
  GeneralConfigurationPayload,
  Institute,
  InstituteStats,
  OpenPaymentFeeConfigItem,
  OpenPaymentLinkItem,
  OpenPaymentTransactionItem,
  PublicSubmissionDoc,
} from '../types/portal';

export type OpenPaymentScreen = 'op-link-manage' | 'op-fee-config' | 'op-rep-transaction';

interface OpenPaymentSuiteProps {
  screen: OpenPaymentScreen;
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  feeConfig: FeeConfigPayload;
  generalConfig?: GeneralConfigurationPayload;
  onFeeConfigUpdated: (nextConfig: FeeConfigPayload, nextStats: InstituteStats) => void;
}

const CHANNELS: OpenPaymentTransactionItem['channel'][] = [
  'bKash',
  'Nagad',
  'Rocket',
  'Card',
  'Bank',
  'Cash',
];

const fmtTk = (n: number) => `৳${Math.round(n || 0).toLocaleString('en-IN')}`;

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n')
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const OpenPaymentSuite: React.FC<OpenPaymentSuiteProps> = ({
  screen,
  institute,
  currentUid,
  canEdit,
  feeConfig,
  generalConfig,
  onFeeConfigUpdated,
}) => {
  const { lang } = useLanguage();
  const isBn = lang === 'bn';

  const webPayEnabled = generalConfig?.enableFeesPaymentByWeb !== 'no';
  const portalReceiptType = generalConfig?.paymentPortalReceiptType || 'A5 Single v2';

  const links = feeConfig.openPaymentLinks || [];
  const feeItems = feeConfig.openPaymentFees || [];
  const transactions = feeConfig.openPaymentTransactions || [];

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pendingSubmissions, setPendingSubmissions] = useState<PublicSubmissionDoc[]>([]);
  const [loadingSubs, setLoadingSubs] = useState(false);
  const [printableTrx, setPrintableTrx] = useState<OpenPaymentTransactionItem | null>(null);

  const syncOpenPayLinkToPublic = React.useCallback(
    async (link: OpenPaymentLinkItem, allFeeItems: OpenPaymentFeeConfigItem[]) => {
      const itemsForLink = allFeeItems
        .filter((f) => f.linkId === link.id && f.active)
        .map((f) => ({
          id: f.id,
          feeName: f.feeName,
          amount: Number(f.amount || 0),
          mandatory: Boolean(f.mandatory),
        }));
      await syncPublicLink({
        slug: link.slug,
        kind: 'open_payment',
        instituteId: institute.id,
        instituteName: institute.name,
        instituteNameBn: institute.nameBn,
        instituteCode: institute.code,
        instituteLogoDataUrl: institute.logoDataUrl,
        title: link.title,
        description: link.description,
        category: link.category,
        defaultAmount: link.defaultAmount,
        allowCustomAmount: link.allowCustomAmount,
        expiresAt: link.expiresAt,
        feeItems: itemsForLink,
        active: link.active && webPayEnabled,
        updatedByUid: currentUid,
      });
    },
    [
      currentUid,
      institute.code,
      institute.id,
      institute.logoDataUrl,
      institute.name,
      institute.nameBn,
      webPayEnabled,
    ]
  );

  useEffect(() => {
    setFeedback(null);
  }, [screen]);

  // Ensure open payment links stay in sync with /publicLinks and enableFeesPaymentByWeb setting
  useEffect(() => {
    if (!canEdit || links.length === 0 || screen !== 'op-link-manage') return;
    let active = true;
    void Promise.all(
      links.map(async (l) => {
        const existing = await getPublicLinkBySlug(l.slug).catch(() => null);
        const expectedActive = l.active && webPayEnabled;
        if ((!existing || existing.active !== expectedActive) && active) {
          await syncOpenPayLinkToPublic(l, feeItems).catch(() => undefined);
        }
      })
    );
    return () => {
      active = false;
    };
  }, [canEdit, links, feeItems, screen, webPayEnabled, syncOpenPayLinkToPublic]);

  // Load pending online submissions for Transactions tab
  useEffect(() => {
    if (screen !== 'op-rep-transaction') return;
    let active = true;
    setLoadingSubs(true);
    void listPublicSubmissions(institute.id, 'open_payment')
      .then((rows) => {
        if (active) setPendingSubmissions(rows.filter((r) => r.status === 'new'));
      })
      .catch(() => {
        if (active) setPendingSubmissions([]);
      })
      .finally(() => {
        if (active) setLoadingSubs(false);
      });
    return () => {
      active = false;
    };
  }, [institute.id, screen]);

  const persistPatch = async (patch: Partial<FeeConfigPayload>, msg: string) => {
    if (!canEdit) return;
    setSaving(true);
    setFeedback(null);
    try {
      const merged = await saveFeeConfigMeta(institute.id, currentUid, feeConfig, patch);
      onFeeConfigUpdated(merged, institute.stats);
      setFeedback({ type: 'success', text: msg });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save open payment data.',
      });
    } finally {
      setSaving(false);
    }
  };

  // 1. Link Manage
  const [linkTitle, setLinkTitle] = useState('');
  const [linkCategory, setLinkCategory] = useState('Admission / Event');
  const [linkDesc, setLinkDesc] = useState('');
  const [linkDefaultAmt, setLinkDefaultAmt] = useState('500');
  const [linkAllowCustom, setLinkAllowCustom] = useState(true);
  const [linkExpires, setLinkExpires] = useState('2026-12-31');

  const handleCreateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkTitle.trim()) return;
    const slug = linkTitle
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `pay-${Date.now().toString(36)}`;
    const item: OpenPaymentLinkItem = {
      id: `opl_${Date.now().toString(36)}`,
      title: linkTitle.trim(),
      slug: `${institute.code.toLowerCase()}-${slug}`,
      category: linkCategory,
      description: linkDesc.trim(),
      allowCustomAmount: linkAllowCustom,
      defaultAmount: Math.max(0, Number(linkDefaultAmt) || 0),
      expiresAt: linkExpires,
      active: true,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    await persistPatch(
      { openPaymentLinks: [item, ...links] },
      isBn ? 'নতুন পেমেন্ট লিংক তৈরি হয়েছে।' : 'Open payment link created.'
    );
    await syncOpenPayLinkToPublic(item, feeItems).catch(() => undefined);
    setLinkTitle('');
    setLinkDesc('');
  };

  const handleToggleLink = async (link: OpenPaymentLinkItem) => {
    if (!canEdit) return;
    const updatedLink = { ...link, active: !link.active };
    const nextLinks = links.map((x) => (x.id === link.id ? updatedLink : x));
    await persistPatch(
      { openPaymentLinks: nextLinks },
      updatedLink.active
        ? isBn ? 'পেমেন্ট লিংক চালু করা হয়েছে।' : 'Payment link activated.'
        : isBn ? 'পেমেন্ট লিংক বন্ধ করা হয়েছে।' : 'Payment link paused.'
    );
    await syncOpenPayLinkToPublic(updatedLink, feeItems).catch(() => undefined);
  };

  const handleDeleteLink = async (link: OpenPaymentLinkItem) => {
    if (!canEdit) return;
    await persistPatch(
      { openPaymentLinks: links.filter((x) => x.id !== link.id) },
      isBn ? 'লিংক মুছে ফেলা হয়েছে।' : 'Payment link deleted.'
    );
    await deletePublicLink(link.slug).catch(() => undefined);
  };

  const handleCopyUrl = (link: OpenPaymentLinkItem) => {
    const url = `${window.location.origin}/?pay=${encodeURIComponent(link.slug)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedId(link.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  // 2. Fee Configure
  const [cfgLinkId, setCfgLinkId] = useState(links[0]?.id || '');
  useEffect(() => {
    if (links.length > 0 && !links.some((l) => l.id === cfgLinkId)) {
      setCfgLinkId(links[0].id);
    }
  }, [links, cfgLinkId]);

  const [cfgFeeName, setCfgFeeName] = useState('');
  const [cfgFeeAmt, setCfgFeeAmt] = useState('300');
  const [cfgMandatory, setCfgMandatory] = useState(true);

  const handleAddFeeConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const link = links.find((l) => l.id === cfgLinkId);
    if (!link || !cfgFeeName.trim()) {
      setFeedback({
        type: 'error',
        text: isBn ? 'লিংক ও ফি-এর নাম দিন।' : 'Select a link and enter a fee name.',
      });
      return;
    }
    const item: OpenPaymentFeeConfigItem = {
      id: `opf_${Date.now().toString(36)}`,
      linkId: link.id,
      linkTitle: link.title,
      feeName: cfgFeeName.trim(),
      amount: Math.max(0, Number(cfgFeeAmt) || 0),
      mandatory: cfgMandatory,
      active: true,
    };
    const nextFeeItems = [item, ...feeItems];
    await persistPatch(
      { openPaymentFees: nextFeeItems },
      isBn ? 'ওপেন পেমেন্ট ফি যুক্ত হয়েছে।' : 'Open payment fee item saved.'
    );
    await syncOpenPayLinkToPublic(link, nextFeeItems).catch(() => undefined);
    setCfgFeeName('');
  };

  // 3. Transactions Report + Record entry
  const [trxLinkId, setTrxLinkId] = useState(links[0]?.id || '');
  const [trxPayer, setTrxPayer] = useState('');
  const [trxPhone, setTrxPhone] = useState('');
  const [trxRef, setTrxRef] = useState('');
  const [trxAmt, setTrxAmt] = useState('500');
  const [trxChannel, setTrxChannel] = useState<OpenPaymentTransactionItem['channel']>('bKash');
  const [trxFilter, setTrxFilter] = useState('all');

  const handleRecordTrx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trxPayer.trim()) return;
    if (hasDigitsInName(trxPayer)) {
      setFeedback({
        type: 'error',
        text: isBn ? 'নামে কোনো সংখ্যা ব্যবহার করা যাবে না।' : 'Payer name cannot contain numbers.',
      });
      return;
    }
    if (trxPhone.trim() && !isValidPhone11(trxPhone)) {
      setFeedback({
        type: 'error',
        text: isBn
          ? 'মোবাইল নাম্বার অবশ্যই ১১ ডিজিটের হতে হবে।'
          : 'Phone number must be exactly 11 digits.',
      });
      return;
    }
    const link = links.find((l) => l.id === trxLinkId);
    const item: OpenPaymentTransactionItem = {
      id: `opt_${Date.now().toString(36)}`,
      trxId: `TRX-${Date.now().toString().slice(-6)}`,
      date: new Date().toISOString().slice(0, 10),
      linkId: link?.id || 'general',
      linkTitle: link?.title || 'General Open Payment',
      payerName: trxPayer.trim(),
      payerPhone: trxPhone.trim(),
      reference: trxRef.trim() || 'Manual Entry',
      amount: Math.max(0, Number(trxAmt) || 0),
      channel: trxChannel,
      status: 'paid',
      note: '',
    };
    await persistPatch(
      { openPaymentTransactions: [item, ...transactions] },
      isBn ? 'লেনদেন রেকর্ড করা হয়েছে।' : 'Open payment transaction recorded.'
    );
    setTrxPayer('');
    setTrxPhone('');
    setTrxRef('');
  };

  const handleApproveSubmission = async (sub: PublicSubmissionDoc) => {
    if (!canEdit) return;
    const rawChannel = String(sub.payload.channel || 'bKash');
    const channel: OpenPaymentTransactionItem['channel'] = CHANNELS.includes(
      rawChannel as OpenPaymentTransactionItem['channel']
    )
      ? (rawChannel as OpenPaymentTransactionItem['channel'])
      : 'bKash';
    const matchedLink = links.find((l) => l.slug === sub.linkSlug);
    const item: OpenPaymentTransactionItem = {
      id: `opt_${Date.now().toString(36)}`,
      trxId: String(sub.payload.trxId || `TRX-${Date.now().toString().slice(-6)}`),
      date: sub.submittedAt.slice(0, 10) || new Date().toISOString().slice(0, 10),
      linkId: matchedLink?.id || sub.linkSlug,
      linkTitle: sub.linkTitle,
      payerName: String(sub.payload.payerName || 'Visitor'),
      payerPhone: String(sub.payload.payerPhone || ''),
      reference: String(sub.payload.reference || 'Public Link'),
      amount: Math.max(0, Number(sub.payload.amount) || 0),
      channel,
      status: 'paid',
      note: String(sub.payload.note || ''),
    };
    await persistPatch(
      { openPaymentTransactions: [item, ...transactions] },
      isBn ? 'অনলাইন পেমেন্ট অনুমোদন ও রেকর্ড হয়েছে।' : 'Online payment approved & recorded.'
    );
    await updatePublicSubmissionStatus(institute.id, sub.id, 'imported').catch(() => undefined);
    setPendingSubmissions((prev) => prev.filter((x) => x.id !== sub.id));
  };

  const handleRejectSubmission = async (subId: string) => {
    if (!canEdit) return;
    setSaving(true);
    try {
      await updatePublicSubmissionStatus(institute.id, subId, 'rejected');
      setPendingSubmissions((prev) => prev.filter((x) => x.id !== subId));
      setFeedback({
        type: 'success',
        text: isBn ? 'আবেদনটি বাতিল করা হয়েছে।' : 'Online submission rejected.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to reject submission.',
      });
    } finally {
      setSaving(false);
    }
  };

  const visibleTrx = useMemo(
    () =>
      transactions.filter((t) =>
        trxFilter === 'all' ? true : t.status === trxFilter || t.channel === trxFilter
      ),
    [transactions, trxFilter]
  );

  const totalPaidAmt = useMemo(
    () =>
      visibleTrx
        .filter((t) => t.status === 'paid')
        .reduce((acc, t) => acc + Number(t.amount || 0), 0),
    [visibleTrx]
  );

  const meta: Record<OpenPaymentScreen, { title: string; subtitle: string; icon: React.ReactNode }> = {
    'op-link-manage': {
      title: isBn ? 'ওপেন পেমেন্ট — লিংক ব্যবস্থাপনা' : 'Open Payment — Link Manage',
      subtitle: isBn ? 'ভর্তি ফরম, ইভেন্ট বা অনুদানের জন্য শেয়ারযোগ্য পেমেন্ট লিংক তৈরি করুন' : 'Create and manage shareable payment links for events, forms, or donations',
      icon: <Network className="w-5 h-5 text-blue-600" />,
    },
    'op-fee-config': {
      title: isBn ? 'ওপেন পেমেন্ট — ফি কনফিগার' : 'Open Payment — Fee Configure',
      subtitle: isBn ? 'প্রতিটি পেমেন্ট লিংকের জন্য নির্ধারিত ফি ও পরিমাণ যুক্ত করুন' : 'Attach mandatory or optional fee items to each open payment link',
      icon: <SlidersHorizontal className="w-5 h-5 text-blue-600" />,
    },
    'op-rep-transaction': {
      title: isBn ? 'ওপেন পেমেন্ট — লেনদেন রিপোর্ট' : 'Open Payment — Transactions',
      subtitle: isBn ? 'সকল ওপেন পেমেন্ট লেনদেন রেকর্ড, প্রিন্ট ও CSV ডাউনলোড করুন' : 'Record, monitor, print, and export open payment transactions',
      icon: <Receipt className="w-5 h-5 text-blue-600" />,
    },
  };

  const cur = meta[screen];

  return (
    <div className="space-y-5">
      <div className={`space-y-5 ${printableTrx ? 'print:hidden' : ''}`}>
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex items-start gap-3.5 shadow-sm print:hidden">
          <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0">
            {cur.icon}
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-semibold text-slate-900">{cur.title}</h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{cur.subtitle}</p>
          </div>
        </div>

        {!webPayEnabled && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900 flex items-center gap-2 print:hidden">
            <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
            <span>
              {isBn
                ? 'সতর্কতা: জেনারেল কনফিগারেশনে "Enable Fees Payment by Web" বর্তমানে বন্ধ (no) করা আছে। তাই পাবলিক ওপেন পেমেন্ট লিংকগুলো সাময়িকভাবে স্থগিত থাকবে।'
                : 'Notice: "Enable Fees Payment by Web" is set to No in General Configuration. Public Open Payment links are currently paused.'}
            </span>
          </div>
        )}

        {feedback && (
          <div
            className={`ip-anim-toast rounded-xl px-4 py-3 text-sm flex items-center gap-2 border print:hidden ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

      {/* 1. LINK MANAGE */}
      {screen === 'op-link-manage' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleCreateLink}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5 shadow-sm"
          >
            <h3 className="text-sm font-semibold text-slate-800">
              {isBn ? 'নতুন পেমেন্ট লিংক' : 'Create Payment Link'}
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'শিরোনাম' : 'Link Title'}</label>
              <input
                value={linkTitle}
                onChange={(e) => setLinkTitle(e.target.value)}
                placeholder="Annual Sports / Admission Form"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'ক্যাটাগরি' : 'Category'}</label>
              <select
                value={linkCategory}
                onChange={(e) => setLinkCategory(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option>Admission / Event</option>
                <option>Donation / Zakat</option>
                <option>Certificate Fee</option>
                <option>Study Tour / Picnic</option>
                <option>Other</option>
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'ডিফল্ট টাকা (৳)' : 'Default (৳)'}</label>
                <input
                  type="text" inputMode="decimal" data-en-num="dec" lang="en"
                  min={0}
                  value={linkDefaultAmt}
                  onChange={(e) => setLinkDefaultAmt(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'মেয়াদ' : 'Expires'}</label>
                <input
                  type="date"
                  value={linkExpires}
                  onChange={(e) => setLinkExpires(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'বিবরণ' : 'Description'}</label>
              <input
                value={linkDesc}
                onChange={(e) => setLinkDesc(e.target.value)}
                placeholder={isBn ? 'সংক্ষিপ্ত নোট' : 'Short note'}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={linkAllowCustom}
                onChange={(e) => setLinkAllowCustom(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              {isBn ? 'কাস্টম টাকা এন্ট্রি করার অনুমতি' : 'Allow custom amount'}
            </label>
            {canEdit && (
              <button
                type="submit"
                disabled={saving}
                className="w-full h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium inline-flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" /> {isBn ? 'লিংক তৈরি করুন' : 'Create Link'}
              </button>
            )}
          </form>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-800">
              {isBn ? 'সক্রিয় পেমেন্ট লিংকসমূহ' : 'Open Payment Links'} ({links.length})
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {links.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">
                  {isBn ? 'কোনো ওপেন পেমেন্ট লিংক নেই।' : 'No payment links created yet.'}
                </div>
              ) : (
                links.map((l) => (
                  <div key={l.id} className="p-3.5 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-medium text-slate-900">{l.title}</span>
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
                        <div className="text-blue-600 font-mono break-all mt-0.5">/?pay={l.slug}</div>
                      </div>
                      <span className="tabular-nums font-semibold text-sm text-slate-900 shrink-0">
                        {fmtTk(l.defaultAmount)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-slate-500">
                      <span>
                        {l.category} · {isBn ? 'মেয়াদ:' : 'Exp:'} <span className="tabular-nums">{l.expiresAt}</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopyUrl(l)}
                          className="h-8 px-2.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                        >
                          <Copy className="w-3 h-3" />
                          {copiedId === l.id ? (isBn ? 'কপি হয়েছে' : 'Copied') : (isBn ? 'কপি' : 'Copy')}
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleToggleLink(l)}
                              className="h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              {l.active ? (isBn ? 'বন্ধ' : 'Pause') : (isBn ? 'চালু' : 'Activate')}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteLink(l)}
                              className="p-2 rounded text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'শিরোনাম / স্লাগ' : 'Title / Slug'}</th>
                    <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'ক্যাটাগরি' : 'Category'}</th>
                    <th className="text-right px-3 py-2.5 font-semibold">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                    <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'মেয়াদ' : 'Expires'}</th>
                    <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'অ্যাকশন' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {links.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                        {isBn ? 'কোনো ওপেন পেমেন্ট লিংক নেই।' : 'No payment links created yet.'}
                      </td>
                    </tr>
                  ) : (
                    links.map((l) => (
                      <tr key={l.id}>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-slate-900">{l.title}</span>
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
                          <div className="text-xs text-blue-600 font-mono">/?pay={l.slug}</div>
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-600">{l.category}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{fmtTk(l.defaultAmount)}</td>
                        <td className="px-3 py-2.5 text-center tabular-nums text-xs text-slate-500">{l.expiresAt}</td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleCopyUrl(l)}
                            className="h-7 px-2.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 mr-1.5"
                          >
                            <Copy className="w-3 h-3" />
                            {copiedId === l.id ? (isBn ? 'কপি হয়েছে' : 'Copied') : (isBn ? 'কপি' : 'Copy')}
                          </button>
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleToggleLink(l)}
                                className="h-7 px-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 mr-1"
                              >
                                {l.active ? (isBn ? 'বন্ধ' : 'Pause') : (isBn ? 'চালু' : 'Activate')}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteLink(l)}
                                className="p-1.5 rounded text-rose-600 hover:bg-rose-50 align-middle"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. FEE CONFIGURE */}
      {screen === 'op-fee-config' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleAddFeeConfig}
            className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5 shadow-sm"
          >
            <h3 className="text-sm font-semibold text-slate-800">
              {isBn ? 'লিংকে ফি যুক্ত করুন' : 'Add Fee Item to Link'}
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'পেমেন্ট লিংক' : 'Payment Link'}</label>
              <select
                value={cfgLinkId}
                onChange={(e) => setCfgLinkId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {links.length === 0 && <option value="">{isBn ? 'আগে লিংক তৈরি করুন' : 'Create a link first'}</option>}
                {links.map((l) => (
                  <option key={l.id} value={l.id}>{l.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'ফি-এর নাম' : 'Fee Item Name'}</label>
              <input
                value={cfgFeeName}
                onChange={(e) => setCfgFeeName(e.target.value)}
                placeholder="Form Fee / Registration"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'পরিমাণ (৳)' : 'Amount (৳)'}</label>
              <input
                type="text" inputMode="decimal" data-en-num="dec" lang="en"
                min={0}
                value={cfgFeeAmt}
                onChange={(e) => setCfgFeeAmt(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm tabular-nums"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={cfgMandatory}
                onChange={(e) => setCfgMandatory(e.target.checked)}
                className="rounded border-slate-300 text-blue-600"
              />
              {isBn ? 'বাধ্যতামূলক (Mandatory)' : 'Mandatory item'}
            </label>
            {canEdit && (
              <button
                type="submit"
                disabled={saving || links.length === 0}
                className="w-full h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Plus className="w-4 h-4" /> {isBn ? 'সংরক্ষণ করুন' : 'Add Fee Item'}
              </button>
            )}
          </form>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 text-sm font-semibold text-slate-800">
              {isBn ? 'কনফিগারকৃত ফি তালিকা' : 'Configured Open Payment Fees'} ({feeItems.length})
            </div>
            <div className="md:hidden divide-y divide-slate-100">
              {feeItems.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">
                  {isBn ? 'কোনো ফি আইটেম যুক্ত নেই।' : 'No fee items configured yet.'}
                </div>
              ) : (
                feeItems.map((f) => (
                  <div key={f.id} className="p-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">{f.feeName}</div>
                      <div className="text-xs text-slate-500 truncate">
                        {f.linkTitle} · {f.mandatory ? (isBn ? 'বাধ্যতামূলক' : 'Mandatory') : (isBn ? 'ঐচ্ছিক' : 'Optional')}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="tabular-nums font-semibold text-sm text-slate-900">{fmtTk(f.amount)}</span>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={async () => {
                            const nextFeeItems = feeItems.filter((x) => x.id !== f.id);
                            await persistPatch(
                              { openPaymentFees: nextFeeItems },
                              isBn ? 'মুছে ফেলা হয়েছে।' : 'Fee item removed.'
                            );
                            const parentLink = links.find((l) => l.id === f.linkId);
                            if (parentLink) {
                              await syncOpenPayLinkToPublic(parentLink, nextFeeItems).catch(() => undefined);
                            }
                          }}
                          className="p-2 rounded text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">{isBn ? 'লিংক' : 'Link'}</th>
                    <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'ফি আইটেম' : 'Fee Item'}</th>
                    <th className="text-right px-3 py-2.5 font-semibold">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                    <th className="text-center px-3 py-2.5 font-semibold">{isBn ? 'ধরন' : 'Rule'}</th>
                    {canEdit && <th className="px-3 py-2.5"></th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {feeItems.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                        {isBn ? 'কোনো ফি আইটেম যুক্ত নেই।' : 'No fee items configured yet.'}
                      </td>
                    </tr>
                  ) : (
                    feeItems.map((f) => (
                      <tr key={f.id}>
                        <td className="px-4 py-2 text-slate-600">{f.linkTitle}</td>
                        <td className="px-3 py-2 font-medium text-slate-900">{f.feeName}</td>
                        <td className="px-3 py-2 text-right tabular-nums font-semibold">{fmtTk(f.amount)}</td>
                        <td className="px-3 py-2 text-center text-xs text-slate-600">
                          {f.mandatory ? (isBn ? 'বাধ্যতামূলক' : 'Mandatory') : (isBn ? 'ঐচ্ছিক' : 'Optional')}
                        </td>
                        {canEdit && (
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={async () => {
                                const nextFeeItems = feeItems.filter((x) => x.id !== f.id);
                                await persistPatch(
                                  { openPaymentFees: nextFeeItems },
                                  isBn ? 'মুছে ফেলা হয়েছে।' : 'Fee item removed.'
                                );
                                const parentLink = links.find((l) => l.id === f.linkId);
                                if (parentLink) {
                                  await syncOpenPayLinkToPublic(parentLink, nextFeeItems).catch(() => undefined);
                                }
                              }}
                              className="p-1.5 rounded text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. TRANSACTION REPORT */}
      {screen === 'op-rep-transaction' && (
        <div className="space-y-5">
          {!loadingSubs && pendingSubmissions.length > 0 && (
            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 space-y-3 print:hidden">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-amber-950">
                    {isBn
                      ? `অনলাইন পেমেন্ট লিংক থেকে জমা (${pendingSubmissions.length})`
                      : `Pending Public Link Submissions (${pendingSubmissions.length})`}
                  </h3>
                  <p className="text-xs text-amber-800">
                    {isBn
                      ? 'TrxID যাচাই করে Approve করলে লেনদেন তালিকায় যুক্ত হবে।'
                      : 'Verify the TrxID below and approve to record it in Open Payment Transactions.'}
                  </p>
                </div>
              </div>
              <div className="space-y-2">
                {pendingSubmissions.map((sub) => (
                  <div
                    key={sub.id}
                    className="bg-white border border-amber-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-900">
                        {String(sub.payload.payerName || '')} ·{' '}
                        <span className="font-mono-num text-emerald-700">
                          ৳{String(sub.payload.amount || 0)}
                        </span>{' '}
                        ({String(sub.payload.channel || '')})
                      </div>
                      <div className="text-slate-600 mt-0.5">
                        {sub.linkTitle} · TrxID:{' '}
                        <strong className="font-mono-num">{String(sub.payload.trxId || '')}</strong> ·{' '}
                        {String(sub.payload.payerPhone || '')}
                      </div>
                    </div>
                    {canEdit && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleApproveSubmission(sub)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-50"
                        >
                          {isBn ? 'অনুমোদন ও রেকর্ড' : 'Approve & Record'}
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleRejectSubmission(sub.id)}
                          className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold disabled:opacity-50"
                        >
                          {isBn ? 'বাতিল' : 'Reject'}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {canEdit && (
            <form
              onSubmit={handleRecordTrx}
              className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-wrap items-end gap-3 print:hidden"
            >
              <div className="w-full sm:w-auto">
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'লিংক' : 'Link'}</label>
                <select
                  value={trxLinkId}
                  onChange={(e) => setTrxLinkId(e.target.value)}
                  className="w-full sm:w-auto h-9 px-2.5 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="general">{isBn ? 'সাধারণ' : 'General'}</option>
                  {links.map((l) => (
                    <option key={l.id} value={l.id}>{l.title}</option>
                  ))}
                </select>
              </div>
              <div className="w-full sm:min-w-[150px] sm:flex-1">
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'প্রদানকারীর নাম' : 'Payer Name'}</label>
                <input
                  value={trxPayer}
                  onChange={(e) => setTrxPayer(sanitizeNameOnly(e.target.value))}
                  placeholder="Full name"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="w-[calc(50%-0.375rem)] sm:w-32">
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'ফোন' : 'Phone'}</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={11}
                  value={trxPhone}
                  onChange={(e) => setTrxPhone(sanitizePhoneInput(e.target.value))}
                  placeholder="01XXXXXXXXX"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-sm tabular-nums"
                />
              </div>
              <div className="w-[calc(50%-0.375rem)] sm:w-24">
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'টাকা (৳)' : 'Amount'}</label>
                <input
                  type="text" inputMode="decimal" data-en-num="dec" lang="en"
                  min={0}
                  value={trxAmt}
                  onChange={(e) => setTrxAmt(e.target.value)}
                  className="w-full h-9 px-2 rounded-lg border border-slate-300 text-sm tabular-nums"
                />
              </div>
              <div className="w-[calc(50%-0.375rem)] sm:w-28">
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'মাধ্যম' : 'Channel'}</label>
                <select
                  value={trxChannel}
                  onChange={(e) => setTrxChannel(e.target.value as OpenPaymentTransactionItem['channel'])}
                  className="w-full h-9 px-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {CHANNELS.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="w-[calc(50%-0.375rem)] sm:w-32">
                <label className="block text-xs font-medium text-slate-600 mb-1">{isBn ? 'রেফারেন্স' : 'Trx Ref'}</label>
                <input
                  value={trxRef}
                  onChange={(e) => setTrxRef(e.target.value)}
                  placeholder="Ref ID"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full sm:w-auto h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> {isBn ? 'রেকর্ড' : 'Record'}
              </button>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {isBn ? 'লেনদেন তালিকা' : 'Open Payment Transactions'} ({visibleTrx.length})
                </h3>
                <p className="text-xs text-emerald-700 font-semibold tabular-nums">
                  {isBn ? 'মোট প্রাপ্ত:' : 'Total Paid:'} {fmtTk(totalPaidAmt)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 print:hidden">
                <select
                  value={trxFilter}
                  onChange={(e) => setTrxFilter(e.target.value)}
                  className="h-8 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  <option value="all">{isBn ? 'সব চ্যানেল' : 'All Channels'}</option>
                  {CHANNELS.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      'open_payment_transactions.csv',
                      ['TrxID', 'Date', 'Link', 'Payer', 'Phone', 'Channel', 'Ref', 'Amount', 'Status'],
                      visibleTrx.map((t) => [
                        t.trxId,
                        t.date,
                        t.linkTitle,
                        t.payerName,
                        t.payerPhone,
                        t.channel,
                        t.reference,
                        t.amount,
                        t.status,
                      ])
                    )
                  }
                  className="h-8 px-3 rounded-lg border border-slate-300 text-xs font-medium inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> CSV
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="h-8 px-3 rounded-lg bg-blue-600 text-white text-xs font-medium inline-flex items-center gap-1"
                >
                  <Printer className="w-3.5 h-3.5" /> {isBn ? 'প্রিন্ট' : 'Print'}
                </button>
              </div>
            </div>
            <div className="md:hidden print:hidden divide-y divide-slate-100">
              {visibleTrx.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-slate-400">
                  {isBn ? 'কোনো লেনদেন পাওয়া যায়নি।' : 'No open payment transactions recorded yet.'}
                </div>
              ) : (
                visibleTrx.map((t) => (
                  <div key={t.id} className="p-3.5 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-blue-700 tabular-nums">{t.trxId}</div>
                        <div className="text-slate-500 tabular-nums">{t.date} · {t.linkTitle}</div>
                      </div>
                      <span className="tabular-nums font-semibold text-sm text-emerald-700 shrink-0">
                        {fmtTk(t.amount)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900">{t.payerName}</div>
                        <div className="text-slate-500 tabular-nums">
                          {t.payerPhone ? `${t.payerPhone} · ` : ''}{t.channel} · {t.reference}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPrintableTrx(t)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Receipt className="w-3.5 h-3.5 text-blue-600" />
                          <span>{isBn ? 'রসিদ' : 'Receipt'}</span>
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() =>
                              persistPatch(
                                { openPaymentTransactions: transactions.filter((x) => x.id !== t.id) },
                                isBn ? 'লেনদেন মুছে ফেলা হয়েছে।' : 'Transaction removed.'
                              )
                            }
                            className="p-2 rounded text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="hidden md:block print:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">TrxID / Date</th>
                    <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'লিংক' : 'Link'}</th>
                    <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'প্রদানকারী' : 'Payer'}</th>
                    <th className="text-left px-3 py-2.5 font-semibold">{isBn ? 'মাধ্যম / রেফ' : 'Channel / Ref'}</th>
                    <th className="text-right px-4 py-2.5 font-semibold">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                    {canEdit && <th className="px-3 py-2.5 print:hidden"></th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleTrx.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        {isBn ? 'কোনো লেনদেন পাওয়া যায়নি।' : 'No open payment transactions recorded yet.'}
                      </td>
                    </tr>
                  ) : (
                    visibleTrx.map((t) => (
                      <tr key={t.id}>
                        <td className="px-4 py-2 text-xs tabular-nums">
                          <div className="font-semibold text-blue-700">{t.trxId}</div>
                          <div className="text-slate-500">{t.date}</div>
                        </td>
                        <td className="px-3 py-2 text-slate-700 text-xs">{t.linkTitle}</td>
                        <td className="px-3 py-2">
                          <div className="font-medium text-slate-900">{t.payerName}</div>
                          <div className="text-xs text-slate-500 tabular-nums">{t.payerPhone}</div>
                        </td>
                        <td className="px-3 py-2 text-xs text-slate-600">
                          {t.channel} · {t.reference}
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums font-semibold text-emerald-700">
                          {fmtTk(t.amount)}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap print:hidden">
                          <button
                            type="button"
                            onClick={() => setPrintableTrx(t)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 mr-1"
                          >
                            <Receipt className="w-3.5 h-3.5 text-blue-600" />
                            <span>{isBn ? 'রসিদ' : 'Receipt'}</span>
                          </button>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() =>
                                persistPatch(
                                  { openPaymentTransactions: transactions.filter((x) => x.id !== t.id) },
                                  isBn ? 'লেনদেন মুছে ফেলা হয়েছে।' : 'Transaction removed.'
                                )
                              }
                              className="p-1.5 rounded text-rose-600 hover:bg-rose-50 align-middle"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      </div>

      {printableTrx && (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/50 print:bg-white print:static flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div
            className={`ip-anim-modal bg-white border border-slate-200 rounded-2xl w-full max-h-[90dvh] overflow-y-auto print:max-h-none print:overflow-visible shadow-lg print:border-0 print:shadow-none my-auto ${
              portalReceiptType === 'POS Thermal 58mm'
                ? 'max-w-[240px]'
                : portalReceiptType === 'POS Thermal 80mm'
                  ? 'max-w-[320px]'
                  : portalReceiptType === 'A5 Double' || portalReceiptType === 'A4'
                    ? 'max-w-3xl'
                    : 'max-w-lg'
            }`}
          >
            <div className="sticky top-0 z-10 bg-white px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between print:hidden">
              <div className="text-xs font-bold text-slate-900">
                {isBn ? 'পেমেন্ট পোর্টাল রসিদ' : 'Open Payment Receipt'} ({portalReceiptType})
              </div>
              <button
                type="button"
                onClick={() => setPrintableTrx(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {portalReceiptType === 'POS Thermal 58mm' || portalReceiptType === 'POS Thermal 80mm' ? (
              <div className="p-4 text-[11px] font-mono-num space-y-2 text-slate-900">
                <div className="text-center border-b border-dashed border-slate-400 pb-2">
                  <div className="font-bold text-xs">{institute.name}</div>
                  <div className="text-[10px] text-slate-600">{institute.address}</div>
                  <div className="font-bold mt-1">OPEN PAYMENT RECEIPT</div>
                </div>
                <div className="space-y-0.5 border-b border-dashed border-slate-400 pb-2">
                  <div className="flex justify-between">
                    <span>TrxID:</span>
                    <strong>{printableTrx.trxId}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>Date:</span>
                    <span>{printableTrx.date}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Payer:</span>
                    <span className="truncate max-w-[130px]">{printableTrx.payerName}</span>
                  </div>
                  {printableTrx.payerPhone && (
                    <div className="flex justify-between">
                      <span>Phone:</span>
                      <span>{printableTrx.payerPhone}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>Purpose:</span>
                    <span className="truncate max-w-[130px]">{printableTrx.linkTitle}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Method:</span>
                    <span>{printableTrx.channel}</span>
                  </div>
                </div>
                <div className="flex justify-between font-bold text-xs pt-1">
                  <span>TOTAL PAID:</span>
                  <span>{fmtTk(printableTrx.amount)}</span>
                </div>
                <div className="text-center text-[10px] text-slate-500 pt-2 border-t border-dashed border-slate-400">
                  Thank you · Ref: {printableTrx.reference}
                </div>
              </div>
            ) : (
              <div
                className={`p-4 sm:p-5 ${
                  portalReceiptType === 'A5 Double' ? 'grid grid-cols-1 md:grid-cols-2 gap-6 divide-y md:divide-y-0 md:divide-x divide-dashed divide-slate-300' : ''
                }`}
              >
                {(portalReceiptType === 'A5 Double' ? ['Office Copy', 'Payer Copy'] : ['Payment Receipt']).map(
                  (copyTitle, copyIdx) => (
                    <div key={copyTitle} className={copyIdx > 0 ? 'pt-4 md:pt-0 md:pl-6 space-y-3 text-xs' : 'space-y-3 text-xs'}>
                      <div className="flex items-start justify-between border-b border-slate-200 pb-2.5">
                        <div>
                          <div className="text-sm font-bold text-slate-900">{institute.name}</div>
                          <div className="text-[11px] text-slate-500">{institute.address}</div>
                        </div>
                        <span className="px-2 py-0.5 text-[10px] font-bold bg-blue-50 text-blue-800 rounded border border-blue-200 shrink-0">
                          {copyTitle}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-slate-50 border border-slate-200 rounded-lg p-3">
                        <div>
                          <div className="text-[10px] text-slate-500">Transaction ID</div>
                          <div className="font-mono-num font-bold text-slate-900">{printableTrx.trxId}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">Date</div>
                          <div className="font-mono-num font-semibold text-slate-900">{printableTrx.date}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">Payer Name</div>
                          <div className="font-semibold text-slate-900">{printableTrx.payerName}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">Mobile</div>
                          <div className="font-mono-num text-slate-800">{printableTrx.payerPhone || '—'}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">Link / Purpose</div>
                          <div className="text-slate-800">{printableTrx.linkTitle}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">Channel / Ref</div>
                          <div className="text-slate-800">
                            {printableTrx.channel} · {printableTrx.reference}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between px-3 py-2.5 bg-emerald-50 border border-emerald-200 rounded-lg">
                        <span className="font-bold text-emerald-950">Paid Amount</span>
                        <span className="font-mono-num font-bold text-base text-emerald-700">
                          {fmtTk(printableTrx.amount)}
                        </span>
                      </div>
                      <div className="pt-4 flex items-center justify-between text-[11px] text-slate-500">
                        <span>Format: {portalReceiptType}</span>
                        <span className="border-t border-slate-300 pt-1 px-3">Authorized Signature</span>
                      </div>
                    </div>
                  )
                )}
              </div>
            )}

            <div className="px-5 py-3.5 border-t border-slate-200 flex justify-end gap-2 print:hidden">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{isBn ? 'প্রিন্ট রসিদ' : 'Print Receipt'}</span>
              </button>
              <button
                type="button"
                onClick={() => setPrintableTrx(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                {isBn ? 'বন্ধ করুন' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
