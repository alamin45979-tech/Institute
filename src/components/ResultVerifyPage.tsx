import React from 'react';
import { ArrowLeft, CheckCircle2, ShieldCheck, XCircle } from 'lucide-react';

export interface VerifyParams {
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
  const vc = params.get('vc')?.trim() || '';
  const sl = params.get('sl')?.trim() || '';
  if (!vc && !sl) return null;
  return {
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
