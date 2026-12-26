import React, { useEffect, useMemo, useState } from 'react';
import { signInAnonymously } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  CreditCard,
  GraduationCap,
  Printer,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { LanguageToggle, useLanguage } from '../lib/i18n';
import {
  hasDigitsInName,
  isValidPhone11,
  sanitizePhoneInput,
} from '../lib/inputValidation';
import { getPublicLinkBySlug, submitPublicForm } from '../services/publicLinkService';
import type {
  PublicLinkDoc,
  PublicSubmissionDoc,
  StudentGender,
  StudentReligion,
} from '../types/portal';

interface PublicLinkPortalProps {
  mode: 'pay' | 'admission';
  slug: string;
  onExitToLogin: () => void;
}

const CHANNELS = ['bKash', 'Nagad', 'Rocket', 'Bank', 'Card'] as const;

export const PublicLinkPortal: React.FC<PublicLinkPortalProps> = ({
  mode,
  slug,
  onExitToLogin,
}) => {
  const { lang, tx } = useLanguage();
  const isBn = lang === 'bn';

  const [loading, setLoading] = useState(true);
  const [link, setLink] = useState<PublicLinkDoc | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedDoc, setSubmittedDoc] = useState<PublicSubmissionDoc | null>(null);

  // Open Payment state
  const [selectedOptionalFees, setSelectedOptionalFees] = useState<string[]>([]);
  const [payerName, setPayerName] = useState('');
  const [payerPhone, setPayerPhone] = useState('');
  const [payerRef, setPayerRef] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payChannel, setPayChannel] = useState<(typeof CHANNELS)[number]>('bKash');
  const [payTrxId, setPayTrxId] = useState('');
  const [payNote, setPayNote] = useState('');

  // Admission state
  const [stuName, setStuName] = useState('');
  const [stuGender, setStuGender] = useState<StudentGender>('Male');
  const [stuReligion, setStuReligion] = useState<StudentReligion>('Islam');
  const [stuDob, setStuDob] = useState('2012-01-01');
  const [stuDept, setStuDept] = useState('');
  const [stuClass, setStuClass] = useState('');
  const [stuShift, setStuShift] = useState('');
  const [stuGroup, setStuGroup] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [prevSchool, setPrevSchool] = useState('');
  const [address, setAddress] = useState('');
  const [admPaymentRef, setAdmPaymentRef] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    setSubmittedDoc(null);
    void getPublicLinkBySlug(slug)
      .then((docData) => {
        if (!active) return;
        setLink(docData);
        if (docData) {
          if (docData.kind === 'open_payment') {
            const mandatorySum = (docData.feeItems || [])
              .filter((f) => f.mandatory)
              .reduce((acc, f) => acc + Number(f.amount || 0), 0);
            const initialAmt = mandatorySum > 0 ? mandatorySum : docData.defaultAmount || 0;
            setPayAmount(String(initialAmt));
          } else {
            const classes = docData.availableClasses || [];
            const lockedClass =
              docData.targetClass && docData.targetClass !== 'ALL'
                ? docData.targetClass
                : classes[0] || '';
            setStuClass(lockedClass);
            setStuDept(docData.departments?.[0] || 'General');
            setStuShift(docData.shifts?.[0] || 'Day');
            setStuGroup(docData.groups?.[0] || 'Common');
          }
        }
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load link details.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug, mode]);

  const feeItemsTotal = useMemo(() => {
    if (!link?.feeItems || link.feeItems.length === 0) return null;
    return link.feeItems.reduce((sum, item) => {
      if (item.mandatory || selectedOptionalFees.includes(item.id)) {
        return sum + Number(item.amount || 0);
      }
      return sum;
    }, 0);
  }, [link?.feeItems, selectedOptionalFees]);

  useEffect(() => {
    if (feeItemsTotal !== null && link?.kind === 'open_payment') {
      setPayAmount(String(feeItemsTotal));
    }
  }, [feeItemsTotal, link?.kind]);

  const expectedKind = mode === 'pay' ? 'open_payment' : 'admission';
  const todayStr = new Date().toISOString().slice(0, 10);
  const isExpired =
    Boolean(link?.expiresAt) && link?.kind === 'open_payment' && (link?.expiresAt || '') < todayStr;
  const isUnavailable =
    !loading && (!link || link.kind !== expectedKind || !link.active || isExpired);

  const ensureSubmitterUid = async (): Promise<string> => {
    if (auth.currentUser) return auth.currentUser.uid;
    const cred = await signInAnonymously(auth);
    return cred.user.uid;
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!link || submitting) return;
    const amt = Number(payAmount);
    if (!payerName.trim() || !payerPhone.trim() || !payTrxId.trim() || !Number.isFinite(amt) || amt <= 0) {
      setSubmitError(
        tx(
          'Please enter your name, mobile number, valid amount, and transaction ID.',
          'অনুগ্রহ করে আপনার নাম, মোবাইল নম্বর, সঠিক পরিমাণ ও ট্রানজেকশন আইডি লিখুন।'
        )
      );
      return;
    }
    if (hasDigitsInName(payerName)) {
      setSubmitError(tx('Name cannot contain numbers.', 'নামে কোনো সংখ্যা ব্যবহার করা যাবে না।'));
      return;
    }
    if (!isValidPhone11(payerPhone)) {
      setSubmitError(
        tx(
          'Mobile number must be exactly 11 digits.',
          'মোবাইল নাম্বার অবশ্যই ১১ ডিজিটের হতে হবে।'
        )
      );
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const uid = await ensureSubmitterUid();
      const selectedItemNames = (link.feeItems || [])
        .filter((f) => f.mandatory || selectedOptionalFees.includes(f.id))
        .map((f) => f.feeName)
        .join(', ');

      const created = await submitPublicForm({
        instituteId: link.instituteId,
        linkSlug: link.slug,
        linkTitle: link.title,
        kind: 'open_payment',
        submitterUid: uid,
        payload: {
          payerName: payerName.trim().slice(0, 120),
          payerPhone: payerPhone.trim().slice(0, 32),
          reference: payerRef.trim().slice(0, 80) || selectedItemNames || 'Online Visitor',
          amount: Math.round(amt),
          channel: payChannel,
          trxId: payTrxId.trim().slice(0, 80),
          note: [selectedItemNames ? `Items: ${selectedItemNames}` : '', payNote.trim()]
            .filter(Boolean)
            .join(' · ')
            .slice(0, 240),
        },
      });
      setSubmittedDoc(created);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : tx('Unable to submit payment details.', 'পেমেন্ট তথ্য জমা দেওয়া যায়নি।')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdmissionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!link || submitting) return;
    if (!stuName.trim() || !guardianName.trim() || !guardianPhone.trim() || !stuClass) {
      setSubmitError(
        tx(
          'Please complete all required student and guardian fields.',
          'শিক্ষার্থী ও অভিভাবকের প্রয়োজনীয় সব তথ্য পূরণ করুন।'
        )
      );
      return;
    }
    if (hasDigitsInName(stuName) || hasDigitsInName(guardianName)) {
      setSubmitError(
        tx(
          'Student and guardian names cannot contain numbers.',
          'শিক্ষার্থী ও অভিভাবকের নামে কোনো সংখ্যা ব্যবহার করা যাবে না।'
        )
      );
      return;
    }
    if (!isValidPhone11(guardianPhone)) {
      setSubmitError(
        tx(
          'Guardian mobile number must be exactly 11 digits.',
          'অভিভাবকের মোবাইল নাম্বার অবশ্যই ১১ ডিজিটের হতে হবে।'
        )
      );
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const uid = await ensureSubmitterUid();
      const created = await submitPublicForm({
        instituteId: link.instituteId,
        linkSlug: link.slug,
        linkTitle: link.title,
        kind: 'admission',
        submitterUid: uid,
        payload: {
          academicYear: link.academicYear || String(new Date().getFullYear()),
          department: stuDept || 'General',
          className: stuClass,
          shift: stuShift || 'Day',
          group: stuGroup || 'Common',
          studentName: stuName.trim().slice(0, 120),
          gender: stuGender,
          religion: stuReligion,
          dateOfBirth: stuDob,
          guardianName: guardianName.trim().slice(0, 120),
          guardianPhone: guardianPhone.trim().slice(0, 32),
          previousSchool: prevSchool.trim().slice(0, 120) || 'N/A',
          address: address.trim().slice(0, 240) || 'N/A',
          paymentRef: admPaymentRef.trim().slice(0, 80),
        },
      });
      setSubmittedDoc(created);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : tx('Unable to submit admission form.', 'ভর্তি আবেদন জমা দেওয়া যায়নি।')
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Bar */}
      <header className="print:hidden h-14 bg-gradient-to-r from-[#1e40af] via-[#1d4ed8] to-[#2563eb] text-white px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3 sticky top-0 z-20 shadow-xs">
        <button
          type="button"
          onClick={onExitToLogin}
          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold text-white/95 hover:text-white bg-white/15 hover:bg-white/25 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{tx('Portal Login', 'পোর্টাল লগইন')}</span>
        </button>
        <div className="flex items-center gap-2 shrink-0">
          <LanguageToggle variant="header" />
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto p-3 sm:p-6">
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="h-14 bg-slate-100 rounded-lg animate-pulse" />
            <div className="h-40 bg-slate-100 rounded-lg animate-pulse" />
          </div>
        ) : loadError ? (
          <div className="ip-anim-screen bg-white border border-rose-200 rounded-xl p-6 text-center space-y-3">
            <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
            <h1 className="text-base font-bold text-slate-900">
              {tx('Unable to load page', 'পৃষ্ঠাটি লোড করা যায়নি')}
            </h1>
            <p className="text-xs text-slate-600">{loadError}</p>
            <button
              type="button"
              onClick={onExitToLogin}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] rounded-lg"
            >
              {tx('Go to Portal Login', 'পোর্টাল লগইনে যান')}
            </button>
          </div>
        ) : isUnavailable ? (
          <div className="ip-anim-screen bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3 shadow-xs">
            <AlertCircle className="w-10 h-10 text-amber-500 mx-auto" />
            <h1 className="text-base font-bold text-slate-900">
              {isExpired
                ? tx('This link has expired', 'এই লিংকের মেয়াদ শেষ হয়েছে')
                : tx('Link unavailable or paused', 'লিংকটি পাওয়া যায়নি বা সাময়িকভাবে বন্ধ আছে')}
            </h1>
            <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
              {tx(
                'Please contact the educational institute office for an active link or verify the URL.',
                'সক্রিয় লিংকের জন্য অনুগ্রহ করে প্রতিষ্ঠানের অফিসে যোগাযোগ করুন অথবা লিংকটি পুনরায় যাচাই করুন।'
              )}
            </p>
            <button
              type="button"
              onClick={onExitToLogin}
              className="mt-2 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
            >
              {tx('Go to Portal Home', 'পোর্টাল হোমে যান')}
            </button>
          </div>
        ) : link ? (
          <div className="ip-anim-screen space-y-5">
            {/* Institute Banner */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-center gap-4 shadow-xs">
              {link.instituteLogoDataUrl ? (
                <img
                  src={link.instituteLogoDataUrl}
                  alt={link.instituteName}
                  className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-[#1e40af] to-[#2563eb] text-white font-bold text-lg flex items-center justify-center shrink-0">
                  {mode === 'pay' ? (
                    <CreditCard className="w-6 h-6" />
                  ) : (
                    <GraduationCap className="w-6 h-6" />
                  )}
                </div>
              )}
              <div className="min-w-0">
                <div className="inline-flex items-center px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[11px] font-bold font-mono-num text-[#2563eb]">
                  {tx('ID:', 'আইডি:')} {link.instituteCode}
                </div>
                <h1 className="text-base sm:text-lg font-bold text-slate-900 mt-1 break-words">
                  {isBn && link.instituteNameBn ? link.instituteNameBn : link.instituteName}
                </h1>
                <p className="text-xs font-semibold text-[#1e40af] mt-0.5">{link.title}</p>
              </div>
            </div>

            {submittedDoc ? (
              <div className="ip-anim-screen bg-white border border-emerald-200 rounded-xl p-6 space-y-4 shadow-xs">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      {mode === 'pay'
                        ? tx('Payment Reference Submitted', 'পেমেন্ট তথ্য সফলভাবে জমা হয়েছে')
                        : tx('Admission Application Submitted', 'ভর্তি আবেদন সফলভাবে জমা হয়েছে')}
                    </h2>
                    <p className="text-xs text-slate-600">
                      {tx(
                        'Keep this reference slip for office verification.',
                        'প্রতিষ্ঠান অফিসে যাচাইয়ের জন্য এই রেফারেন্স স্লিপটি সংরক্ষণ করুন।'
                      )}
                    </p>
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 sm:p-4 text-xs space-y-2.5">
                  <div className="flex flex-wrap justify-between gap-1 sm:gap-2">
                    <span className="text-slate-500">{tx('Reference ID:', 'রেফারেন্স আইডি:')}</span>
                    <span className="font-mono-num font-bold text-[#1e40af] break-all text-right">{submittedDoc.id}</span>
                  </div>
                  <div className="flex flex-wrap justify-between gap-1 sm:gap-2">
                    <span className="text-slate-500">{tx('Submitted At:', 'জমার সময়:')}</span>
                    <span className="font-mono-num text-slate-800 text-right">{submittedDoc.submittedAt}</span>
                  </div>
                  {mode === 'pay' ? (
                    <>
                      <div className="flex flex-wrap justify-between gap-1 sm:gap-2">
                        <span className="text-slate-500">{tx('Payer Name:', 'প্রদানকারীর নাম:')}</span>
                        <span className="font-semibold text-slate-900 break-words text-right">
                          {String(submittedDoc.payload.payerName || '')}
                        </span>
                      </div>
                      <div className="flex flex-wrap justify-between gap-1 sm:gap-2">
                        <span className="text-slate-500">{tx('Amount / Channel:', 'পরিমাণ / মাধ্যম:')}</span>
                        <span className="font-mono-num font-bold text-emerald-700 break-all text-right">
                          ৳{String(submittedDoc.payload.amount || 0)} ·{' '}
                          {String(submittedDoc.payload.channel || '')} (
                          {String(submittedDoc.payload.trxId || '')})
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex flex-wrap justify-between gap-1 sm:gap-2">
                        <span className="text-slate-500">{tx('Applicant:', 'আবেদনকারী:')}</span>
                        <span className="font-semibold text-slate-900 break-words text-right">
                          {String(submittedDoc.payload.studentName || '')}
                        </span>
                      </div>
                      <div className="flex flex-wrap justify-between gap-1 sm:gap-2">
                        <span className="text-slate-500">{tx('Class / Year:', 'শ্রেণি / শিক্ষাবর্ষ:')}</span>
                        <span className="font-semibold text-slate-800 text-right">
                          {String(submittedDoc.payload.className || '')} (
                          {String(submittedDoc.payload.academicYear || '')})
                        </span>
                      </div>
                      <div className="flex flex-wrap justify-between gap-1 sm:gap-2">
                        <span className="text-slate-500">{tx('Guardian Phone:', 'অভিভাবকের ফোন:')}</span>
                        <span className="font-mono-num text-slate-800 text-right">
                          {String(submittedDoc.payload.guardianPhone || '')}
                        </span>
                      </div>
                    </>
                  )}
                </div>

                <div className="print:hidden flex flex-wrap items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{tx('Print Slip', 'স্লিপ প্রিন্ট করুন')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSubmittedDoc(null);
                      setPayTrxId('');
                    }}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
                  >
                    {tx('Submit Another', 'আরেকটি জমা দিন')}
                  </button>
                </div>
              </div>
            ) : mode === 'pay' ? (
              <form
                onSubmit={handlePaymentSubmit}
                className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 text-xs text-slate-600">
                  <span>
                    <strong>{tx('Category:', 'ক্যাটাগরি:')}</strong> {link.category || 'General'}
                  </span>
                  {link.expiresAt && (
                    <span className="inline-flex items-center gap-1 font-mono-num">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      {tx('Valid until:', 'মেয়াদ:')} {link.expiresAt}
                    </span>
                  )}
                </div>

                {link.description && (
                  <p className="text-xs text-slate-600 leading-relaxed">{link.description}</p>
                )}

                <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900 leading-relaxed">
                  {tx(
                    'Send your payment to the institute via bKash, Nagad, Rocket, or Bank, then submit your details and Transaction ID (TrxID) below for office verification.',
                    'প্রতিষ্ঠানের নির্ধারিত বিকাশ/নগদ/রকেট/ব্যাংক অ্যাকাউন্টে টাকা পাঠিয়ে নিচে আপনার নাম, মোবাইল ও ট্রানজেকশন আইডি (TrxID) লিখে জমা দিন।'
                  )}
                </div>

                {submitError && (
                  <div className="ip-anim-toast p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
                    {submitError}
                  </div>
                )}

                {link.feeItems && link.feeItems.length > 0 && (
                  <div className="space-y-2 border border-slate-200 rounded-lg p-3 bg-slate-50/70">
                    <div className="text-xs font-bold text-slate-800">
                      {tx('Fee Breakdown', 'ফি বিবরণী')}
                    </div>
                    {link.feeItems.map((item) => {
                      const checked =
                        item.mandatory || selectedOptionalFees.includes(item.id);
                      return (
                        <label
                          key={item.id}
                          className="flex items-center justify-between gap-2 text-xs text-slate-700 cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={item.mandatory}
                              onChange={(e) => {
                                if (item.mandatory) return;
                                setSelectedOptionalFees((prev) =>
                                  e.target.checked
                                    ? [...prev, item.id]
                                    : prev.filter((id) => id !== item.id)
                                );
                              }}
                              className="rounded border-slate-300 text-blue-600"
                            />
                            <span>
                              {item.feeName}{' '}
                              {item.mandatory && (
                                <span className="text-[10px] text-blue-700 font-semibold">
                                  ({tx('Required', 'বাধ্যতামূলক')})
                                </span>
                              )}
                            </span>
                          </span>
                          <span className="font-mono-num font-semibold">৳{item.amount}</span>
                        </label>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Payer Full Name', 'প্রদানকারীর নাম')} *
                    </label>
                    <input
                      type="text"
                      required
                      value={payerName}
                      onChange={(e) => setPayerName(e.target.value)}
                      placeholder={tx('Full name', 'আপনার পূর্ণ নাম')}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Mobile Number', 'মোবাইল নম্বর')} *
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={11}
                      required
                      value={payerPhone}
                      onChange={(e) => setPayerPhone(sanitizePhoneInput(e.target.value))}
                      placeholder="01XXXXXXXXX"
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Amount (BDT)', 'টাকার পরিমাণ (৳)')} *
                    </label>
                    <input
                      type="text" inputMode="decimal" data-en-num="dec" lang="en"
                      min={1}
                      required
                      readOnly={!link.allowCustomAmount && feeItemsTotal === null}
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg font-mono-num bg-white read-only:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Payment Channel', 'পেমেন্ট মাধ্যম')} *
                    </label>
                    <select
                      value={payChannel}
                      onChange={(e) =>
                        setPayChannel(e.target.value as (typeof CHANNELS)[number])
                      }
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg bg-white"
                    >
                      {CHANNELS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Transaction ID (TrxID)', 'ট্রানজেকশন আইডি (TrxID)')} *
                    </label>
                    <input
                      type="text"
                      required
                      value={payTrxId}
                      onChange={(e) => setPayTrxId(e.target.value)}
                      placeholder="e.g., BKH82910XY"
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Student ID / Class Reference', 'শিক্ষার্থী আইডি / শ্রেণি (ঐচ্ছিক)')}
                    </label>
                    <input
                      type="text"
                      value={payerRef}
                      onChange={(e) => setPayerRef(e.target.value)}
                      placeholder={tx('Optional ID or class', 'ঐচ্ছিক আইডি বা শ্রেণি')}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="text-xs">
                  <label className="block font-semibold text-slate-700 mb-1">
                    {tx('Additional Note', 'অতিরিক্ত নোট (ঐচ্ছিক)')}
                  </label>
                  <input
                    type="text"
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                    placeholder={tx('Optional remark', 'ঐচ্ছিক মন্তব্য')}
                    className="w-full h-10 px-3 border border-slate-300 rounded-lg"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-11 rounded-lg bg-gradient-to-r from-[#1e40af] to-[#2563eb] hover:from-[#1d4ed8] hover:to-[#1d4ed8] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <Send className="w-4 h-4" />
                  <span>
                    {submitting
                      ? tx('Submitting...', 'জমা হচ্ছে...')
                      : tx('Submit Payment Details', 'পেমেন্ট তথ্য জমা দিন')}
                  </span>
                </button>
              </form>
            ) : (
              <form
                onSubmit={handleAdmissionSubmit}
                className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 text-xs text-slate-600">
                  <span>
                    <strong>{tx('Academic Year:', 'শিক্ষাবর্ষ:')}</strong>{' '}
                    <span className="font-mono-num">{link.academicYear || '2026'}</span>
                  </span>
                  {Number(link.applicationFee || 0) > 0 && (
                    <span className="font-mono-num font-bold text-[#1e40af]">
                      {tx('Form Fee:', 'ফরম ফি:')} ৳{link.applicationFee}
                    </span>
                  )}
                </div>

                {link.description && (
                  <p className="text-xs text-slate-600 leading-relaxed">{link.description}</p>
                )}

                {submitError && (
                  <div className="ip-anim-toast p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
                    {submitError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Student Full Name', 'শিক্ষার্থীর পূর্ণ নাম')} *
                    </label>
                    <input
                      type="text"
                      required
                      value={stuName}
                      onChange={(e) => setStuName(e.target.value)}
                      placeholder={tx('Applicant full name', 'আবেদনকারীর পূর্ণ নাম')}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Class Applying For', 'ভর্তি ইচ্ছুক শ্রেণি')} *
                    </label>
                    <select
                      value={stuClass}
                      disabled={Boolean(link.targetClass && link.targetClass !== 'ALL')}
                      onChange={(e) => setStuClass(e.target.value)}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                    >
                      {(link.targetClass && link.targetClass !== 'ALL'
                        ? [link.targetClass]
                        : link.availableClasses?.length
                          ? link.availableClasses
                          : ['Class 6', 'Class 7', 'Class 8', 'Class 9']
                      ).map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Department', 'বিভাগ')}
                    </label>
                    <select
                      value={stuDept}
                      onChange={(e) => setStuDept(e.target.value)}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg bg-white"
                    >
                      {(link.departments?.length ? link.departments : ['General']).map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Shift', 'শিফট')}
                    </label>
                    <select
                      value={stuShift}
                      onChange={(e) => setStuShift(e.target.value)}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg bg-white"
                    >
                      {(link.shifts?.length ? link.shifts : ['Day', 'Morning']).map((sh) => (
                        <option key={sh} value={sh}>
                          {sh}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Group', 'গ্রুপ')}
                    </label>
                    <select
                      value={stuGroup}
                      onChange={(e) => setStuGroup(e.target.value)}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg bg-white"
                    >
                      {(link.groups?.length ? link.groups : ['Common', 'Science', 'Humanities', 'Commerce']).map(
                        (g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Gender', 'লিঙ্গ')} *
                    </label>
                    <select
                      value={stuGender === 'Female' ? 'Female' : 'Male'}
                      onChange={(e) => setStuGender(e.target.value as StudentGender)}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="Male">{tx('Male', 'মেল (ছেলে)')}</option>
                      <option value="Female">{tx('Female', 'ফিমেল (মেয়ে)')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Religion', 'ধর্ম')}
                    </label>
                    <select
                      value={
                        stuReligion === 'Hinduism' ||
                        stuReligion === 'Christianity' ||
                        stuReligion === 'Buddhism'
                          ? stuReligion
                          : 'Islam'
                      }
                      onChange={(e) => setStuReligion(e.target.value as StudentReligion)}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="Islam">{tx('Islam', 'ইসলাম')}</option>
                      <option value="Hinduism">{tx('Hinduism', 'হিন্দু')}</option>
                      <option value="Christianity">{tx('Christianity', 'খ্রিস্টান')}</option>
                      <option value="Buddhism">{tx('Buddhism', 'বৌদ্ধ')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Date of Birth', 'জন্ম তারিখ')} *
                    </label>
                    <input
                      type="date"
                      required
                      value={stuDob}
                      onChange={(e) => setStuDob(e.target.value)}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Guardian Name', 'অভিভাবকের নাম')} *
                    </label>
                    <input
                      type="text"
                      required
                      value={guardianName}
                      onChange={(e) => setGuardianName(e.target.value)}
                      placeholder={tx('Father / Mother / Guardian', 'পিতা / মাতা / অভিভাবক')}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Guardian Mobile', 'অভিভাবকের মোবাইল নম্বর')} *
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={11}
                      required
                      value={guardianPhone}
                      onChange={(e) => setGuardianPhone(sanitizePhoneInput(e.target.value))}
                      placeholder="01XXXXXXXXX"
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Previous School / Madrasah', 'পূর্ববর্তী প্রতিষ্ঠান')}
                    </label>
                    <input
                      type="text"
                      value={prevSchool}
                      onChange={(e) => setPrevSchool(e.target.value)}
                      placeholder={tx('Optional', 'ঐচ্ছিক')}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">
                      {tx('Full Address', 'পূর্ণ ঠিকানা')} *
                    </label>
                    <input
                      type="text"
                      required
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder={tx('Village / Road, Upazila, District', 'গ্রাম/মহল্লা, উপজেলা, জেলা')}
                      className="w-full h-10 px-3 border border-slate-300 rounded-lg"
                    />
                  </div>
                  {Number(link.applicationFee || 0) > 0 && (
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-slate-700 mb-1">
                        {tx('Form Fee Payment Reference (TrxID)', 'ফরম ফি ট্রানজেকশন আইডি (যদি পরিশোধ করে থাকেন)')}
                      </label>
                      <input
                        type="text"
                        value={admPaymentRef}
                        onChange={(e) => setAdmPaymentRef(e.target.value)}
                        placeholder="bKash / Nagad TrxID (Optional)"
                        className="w-full h-10 px-3 border border-slate-300 rounded-lg font-mono-num"
                      />
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-11 rounded-lg bg-gradient-to-r from-[#1e40af] to-[#2563eb] hover:from-[#1d4ed8] hover:to-[#1d4ed8] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <Send className="w-4 h-4" />
                  <span>
                    {submitting
                      ? tx('Submitting...', 'আবেদন জমা হচ্ছে...')
                      : tx('Submit Admission Application', 'ভর্তি আবেদন জমা দিন')}
                  </span>
                </button>
              </form>
            )}

            <div className="print:hidden flex items-center justify-center gap-1.5 text-[11px] text-slate-500 py-2">
              <ShieldCheck className="w-3.5 h-3.5 text-[#2563eb]" />
              <span>{tx('Verified public portal link', 'যাচাইকৃত পাবলিক পোর্টাল লিংক')}</span>
            </div>
          </div>
        ) : null}
      </main>
    </div>
  );
};
