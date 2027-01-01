import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Maximize2,
  Minimize2,
  Printer,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { fetchPublicTranscript, type PublicTranscriptRecord } from '../lib/publicTranscripts';
import { AcademicTranscriptSheet } from './AcademicTranscriptSheet';
import type { ExamResultDoc, Institute, StudentRecord } from '../types/portal';

export interface VerifyParams {
  pt?: string;
  eiin: string;
  sl: string;
  id: string;
  r: string;
  t: string;
  gpa: string;
  g: string;
  st: string;
  vc: string;
  inst?: string;
  n?: string;
  c?: string;
  ex?: string;
}

export function parseVerifyParamsFromLocation(): VerifyParams | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  if (params.get('verify') !== '1') return null;
  const pt = params.get('pt')?.trim() || '';
  const vc = params.get('vc')?.trim() || '';
  const sl = params.get('sl')?.trim() || '';
  if (!pt && !vc && !sl) return null;
  return {
    pt: pt || undefined,
    eiin: params.get('eiin')?.trim() || '',
    sl,
    id: params.get('id')?.trim() || '',
    r: params.get('r')?.trim() || '',
    t: params.get('t')?.trim() || '',
    gpa: params.get('gpa')?.trim() || '',
    g: params.get('g')?.trim() || '',
    st: params.get('st')?.trim() || '',
    vc,
    inst: params.get('inst')?.trim() || undefined,
    n: params.get('n')?.trim() || undefined,
    c: params.get('c')?.trim() || undefined,
    ex: params.get('ex')?.trim() || undefined,
  };
}

interface ResultVerifyPageProps {
  data: VerifyParams;
  onBackToPortal: () => void;
}

export const ResultVerifyPage: React.FC<ResultVerifyPageProps> = ({ data, onBackToPortal }) => {
  const [loading, setLoading] = useState(Boolean(data.pt));
  const [record, setRecord] = useState<PublicTranscriptRecord | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fitDesktopWidth, setFitDesktopWidth] = useState(false);

  useEffect(() => {
    let active = true;
    if (!data.pt) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setRecord(null);

    fetchPublicTranscript(data.pt)
      .then((res) => {
        if (!active) return;
        if (!res) {
          setErrorMsg(
            'This marksheet has not been published online yet or the QR link is invalid.'
          );
        } else if (!res.active) {
          setErrorMsg('This online marksheet has been unpublished or revoked by the institute.');
        } else if (data.vc && res.verifyCode.toUpperCase() !== data.vc.toUpperCase()) {
          setErrorMsg(
            'Verification code mismatch. This printed copy does not match the official online record.'
          );
        } else {
          setRecord(res);
        }
      })
      .catch((err) => {
        if (!active) return;
        console.warn('Online verification fetch error:', err);
        const code = (err as { code?: string } | null)?.code || '';
        const msg = err instanceof Error ? err.message : String(err || '');
        if (code === 'permission-denied' || msg.toLowerCase().includes('permission')) {
          setErrorMsg(
            'This online marksheet has been unpublished or revoked by the institute.'
          );
        } else {
          setErrorMsg(
            'Could not load the online marksheet right now. Please check your internet connection and retry.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [data.pt, data.vc]);

  // Mode 1: Online Full Marksheet Verification via publicToken (?pt=...)
  if (data.pt) {
    if (loading) {
      return (
        <div className="min-h-dvh bg-slate-100 flex flex-col items-center justify-center p-6 gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#0f4c5c]/10 flex items-center justify-center">
            <Loader2 className="w-6 h-6 text-[#0f4c5c] animate-spin" />
          </div>
          <div className="text-center">
            <h1 className="text-sm font-extrabold text-slate-900">
              Verifying Official Marksheet...
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              অফিসিয়াল অনলাইন মার্কশিট যাচাই করা হচ্ছে...
            </p>
          </div>
        </div>
      );
    }

    if (errorMsg || !record) {
      return (
        <div className="min-h-dvh bg-slate-100 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-rose-200 shadow-lg overflow-hidden">
            <div className="px-5 py-5 bg-rose-700 text-white text-center">
              <div className="w-12 h-12 rounded-full bg-white/15 flex items-center justify-center mx-auto mb-2.5">
                <AlertTriangle className="w-6 h-6 text-rose-100" />
              </div>
              <h1 className="text-base font-extrabold">Verification Unavailable</h1>
              <p className="text-xs text-rose-100 mt-0.5">অনলাইন যাচাই সম্পন্ন করা যায়নি</p>
            </div>
            <div className="p-5 space-y-4 text-center">
              <p className="text-xs text-slate-700 leading-relaxed">
                {errorMsg || 'Official record not found.'}
              </p>
              {data.vc && (
                <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] font-mono-num text-slate-600">
                  Ref Code: <strong className="text-slate-900">{data.vc}</strong>
                </div>
              )}
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="w-full h-10 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  Try Again
                </button>
                <button
                  type="button"
                  onClick={onBackToPortal}
                  className="w-full h-10 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Portal</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    const { snapshot } = record;
    const isBn = snapshot.options.transcriptLang === 'bn';
    const tx = (en: string, bn: string) => (isBn ? bn : en);

    const instObj = {
      ...snapshot.institute,
      instituteType: 'School',
      email: '',
      status: 'active',
      planName: '',
      subscriptionExpiresAt: '',
      studentLimit: 0,
      smsBalanceMasking: 0,
      smsBalanceNonMasking: 0,
      smsRate: 0,
      portalUsername: '',
      enabledModules: [],
      stats: { students: 0, teachers: 0, staff: 0, classes: 0 },
      createdByUid: '',
      createdAt: '',
      updatedAt: '',
    } as unknown as Institute;

    const resultObj = {
      ...snapshot.resultDoc,
      rows: [snapshot.row],
      processedByUid: '',
      createdAt: '',
      updatedAt: '',
    } as unknown as ExamResultDoc;

    const studentObj = snapshot.student
      ? ({
          id: snapshot.row.studentId,
          ...snapshot.student,
        } as unknown as StudentRecord)
      : null;

    const issuedFormatted = (() => {
      try {
        return new Date(snapshot.issuedAt).toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        });
      } catch {
        return '';
      }
    })();

    return (
      <div className="min-h-dvh bg-slate-100 print:bg-white py-4 sm:py-6 px-2.5 sm:px-4 print:p-0">
        {/* Top Online Verification Action Bar (hidden when printing) */}
        <div className="max-w-[820px] mx-auto mb-3 print:hidden bg-white rounded-2xl border border-emerald-200 shadow-sm px-3.5 sm:px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-extrabold text-emerald-800 flex items-center gap-1.5 flex-wrap">
                <span>{tx('Official Verified Marksheet', 'যাচাইকৃত আসল অনলাইন মার্কশিট')}</span>
                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                  <CheckCircle2 className="w-3 h-3" />
                  {snapshot.published ? tx('Published', 'প্রকাশিত') : tx('Verified', 'যাচাইকৃত')}
                </span>
              </div>
              <div className="text-[10.5px] text-slate-600 font-mono-num truncate mt-0.5">
                SL: <strong>{record.serialNo}</strong> · Code: <strong>{record.verifyCode}</strong>
                {issuedFormatted ? ` · Synced ${issuedFormatted}` : ''}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={() => setFitDesktopWidth((v) => !v)}
              className="sm:hidden h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              {fitDesktopWidth ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
              <span>{fitDesktopWidth ? tx('Mobile View', 'মোবাইল ভিউ') : tx('A4 View', 'A4 ভিউ')}</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="h-8 px-3 rounded-lg bg-[#0f4c5c] hover:bg-[#0c3c49] text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{tx('Print / Save PDF', 'প্রিন্ট / PDF')}</span>
            </button>

            <button
              type="button"
              onClick={onBackToPortal}
              className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{tx('Portal', 'পোর্টাল')}</span>
            </button>
          </div>
        </div>

        {/* Exact Official Academic Transcript Sheet */}
        <div
          className={`max-w-[820px] mx-auto ${
            fitDesktopWidth ? 'overflow-x-auto pb-2' : ''
          } print:overflow-visible print:max-w-none`}
        >
          <div
            className={`shadow-xl print:shadow-none rounded-lg print:rounded-none bg-white ${
              fitDesktopWidth ? 'w-[794px]' : 'w-full'
            } print:w-full`}
          >
            <AcademicTranscriptSheet
              institute={instObj}
              resultDoc={resultObj}
              row={snapshot.row}
              student={studentObj}
              gradeRules={snapshot.gradeRules}
              classOrder={snapshot.classOrder}
              assets={snapshot.assets}
              conduct={snapshot.conduct}
              options={snapshot.options}
              forceDesktopLayout={fitDesktopWidth}
              statsOverride={snapshot.statsOverride}
            />
          </div>
        </div>

        <p className="max-w-[820px] mx-auto mt-3 text-center text-[10.5px] text-slate-500 print:hidden">
          {tx(
            'Displayed directly from the institute’s verified online record. Compare with any printed copy to confirm authenticity.',
            'এই মার্কশিটটি সরাসরি প্রতিষ্ঠানের ভেরিফাইড অনলাইন রেকর্ড থেকে প্রদর্শিত হচ্ছে। প্রিন্ট কপির সত্যতা যাচাই করতে তথ্য মিলিয়ে নিন।'
          )}
        </p>
      </div>
    );
  }

  // Mode 2: Legacy Summary-Only QR Verification Card (backward compatible)
  const passed = data.st === 'P';
  const failed = data.st === 'F';

  return (
    <div className="min-h-dvh bg-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border-2 border-[#0f4c5c]/25 shadow-xl overflow-hidden">
        <div
          className="px-5 py-5 text-white text-center"
          style={{ background: 'linear-gradient(135deg, #0f4c5c 0%, #0f8f7f 100%)' }}
        >
          <div className="w-12 h-12 rounded-full bg-white/15 border border-white/30 flex items-center justify-center mx-auto mb-2.5">
            <ShieldCheck className="w-6 h-6 text-[#f0d08a]" />
          </div>
          <h1 className="text-base font-extrabold tracking-wide uppercase">
            Academic Transcript Verification
          </h1>
          <p className="text-xs text-white/85 mt-0.5">
            {data.inst || (data.eiin ? `Institute EIIN / Code: ${data.eiin}` : 'Official Portal Verification')}
          </p>
        </div>

        <div className="p-5 space-y-4">
          <div
            className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-bold ${
              passed
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : failed
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-sky-50 border-sky-200 text-sky-800'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              {passed ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : failed ? (
                <XCircle className="w-4 h-4 shrink-0" />
              ) : (
                <ShieldCheck className="w-4 h-4 shrink-0" />
              )}
              <span>
                {passed ? 'RESULT: PASSED' : failed ? 'RESULT: FAILED' : 'TRANSCRIPT RECORD'}
              </span>
            </span>
            <span className="font-mono-num text-[11px] px-2 py-0.5 rounded bg-white/80 border border-current/20">
              {data.g || '—'}
            </span>
          </div>

          <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 text-xs overflow-hidden">
            {data.n && (
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span className="text-slate-500 font-medium">Student Name</span>
                <span className="font-bold text-slate-900 text-right">{data.n}</span>
              </div>
            )}
            {data.eiin && (
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span className="text-slate-500 font-medium">Institute EIIN / Code</span>
                <span className="font-mono-num font-bold text-slate-900">{data.eiin}</span>
              </div>
            )}
            {data.c && (
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span className="text-slate-500 font-medium">Class</span>
                <span className="font-semibold text-slate-900">{data.c}</span>
              </div>
            )}
            {data.ex && (
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span className="text-slate-500 font-medium">Examination</span>
                <span className="font-semibold text-slate-900 text-right">{data.ex}</span>
              </div>
            )}
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
              <span className="text-slate-500 font-medium">Roll & Student ID</span>
              <span className="font-mono-num font-bold text-[#0f4c5c]">
                {data.r || '—'} · {data.id || '—'}
              </span>
            </div>
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
              <span className="text-slate-500 font-medium">Total Marks</span>
              <span className="font-mono-num font-extrabold text-slate-900">{data.t || '—'}</span>
            </div>
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
              <span className="text-slate-500 font-medium">GPA / Grade</span>
              <span className="font-mono-num font-extrabold text-slate-900">
                {data.gpa || '—'} ({data.g || '—'})
              </span>
            </div>
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-slate-50">
              <span className="text-slate-500 font-medium">Serial No.</span>
              <span className="font-mono-num font-bold text-slate-800">{data.sl || '—'}</span>
            </div>
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-slate-50">
              <span className="text-slate-500 font-medium">Verification Code</span>
              <span className="font-mono-num font-extrabold text-[#0f4c5c] tracking-wide">
                {data.vc || '—'}
              </span>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 leading-relaxed text-center">
            Compare this summary and verification code with the printed marksheet. For official database confirmation, authorized staff may sign in to the portal.
          </p>

          <button
            type="button"
            onClick={onBackToPortal}
            className="w-full h-10 rounded-xl bg-[#0f4c5c] hover:bg-[#0c3c49] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Portal</span>
          </button>
        </div>
      </div>
    </div>
  );
};
