import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Award,
  ArrowUpRight,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  History,
  RotateCcw,
  X,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import {
  buildNoticeRowsFromBatch,
  cleanFileSegment,
  exportPromotionNoticeExcel,
  exportPromotionNoticePdf,
  formatPromoDateTime,
} from '../lib/studentPromoShared';
import type { StudentPromotionBatch } from '../types/portal';

interface PromotionHistoryModalProps {
  open: boolean;
  onClose: () => void;
  instituteName: string;
  batches: StudentPromotionBatch[];
  loading?: boolean;
  onRevertBatch?: (batch: StudentPromotionBatch) => void;
}

export const PromotionHistoryModal: React.FC<PromotionHistoryModalProps> = ({
  open,
  onClose,
  instituteName,
  batches,
  loading = false,
  onRevertBatch,
}) => {
  const { tx, lang } = useLanguage();
  const [pdfBusyId, setPdfBusyId] = useState<string | null>(null);

  const handleExcel = (batch: StudentPromotionBatch) => {
    const rows = buildNoticeRowsFromBatch(batch);
    const title = `Promotion Notice (${batch.mode === 'with-merit' ? 'With Merit' : 'Without Merit'})`;
    const subtitle = `${batch.fromSummary} → ${batch.toSummary} · ${formatPromoDateTime(batch.createdAt)}`;
    const file = `Promotion_${cleanFileSegment(batch.target.className)}_${cleanFileSegment(
      batch.target.academicYear
    )}_${cleanFileSegment(batch.target.section)}.xlsx`;
    exportPromotionNoticeExcel(file, title, subtitle, rows);
  };

  const handlePdf = async (batch: StudentPromotionBatch) => {
    setPdfBusyId(batch.id);
    try {
      const rows = buildNoticeRowsFromBatch(batch);
      const isBn = lang === 'bn';
      const title = isBn
        ? `শ্রেণি উত্তীর্ণ তালিকা (${batch.mode === 'with-merit' ? 'মেধাক্রমসহ' : 'মেধাক্রম ছাড়া'})`
        : `Promotion Notice (${batch.mode === 'with-merit' ? 'With Merit' : 'Without Merit'})`;
      const subtitle = `${batch.fromSummary} → ${batch.toSummary} · ${formatPromoDateTime(batch.createdAt)}`;
      const file = `Promotion_${cleanFileSegment(batch.target.className)}_${cleanFileSegment(
        batch.target.academicYear
      )}_${cleanFileSegment(batch.target.section)}.pdf`;
      await exportPromotionNoticePdf(file, instituteName, title, subtitle, rows, {
        isBangla: isBn,
      });
    } finally {
      setPdfBusyId(null);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-3 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[700px] max-h-[85vh] bg-white rounded-2xl border border-[#b9ddd5] shadow-[0_20px_50px_rgba(3,49,47,0.22)] flex flex-col overflow-hidden"
          >
            <div
              className="px-5 py-4 flex items-center justify-between shrink-0"
              style={{ background: 'linear-gradient(90deg, #03312f 0%, #0f8f7f 100%)' }}
            >
              <div className="flex items-center gap-2 text-white">
                <History className="w-4 h-4" />
                <h3 className="text-[15px] font-semibold">
                  {tx('Promotion History Log', 'প্রমোশন হিস্ট্রি লগ')}
                </h3>
                <span className="px-2 py-0.5 rounded-md bg-white/15 text-[11px] font-semibold font-mono-num">
                  {batches.length}
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="text-white/80 hover:text-white p-1 rounded cursor-pointer"
                aria-label="Close history"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto flex-1 bg-[#f4fbf9]/60">
              {loading ? (
                <div className="py-12 text-center text-sm text-[#4c726d]">
                  {tx('Loading promotion history...', 'প্রমোশন হিস্ট্রি লোড হচ্ছে...')}
                </div>
              ) : batches.length === 0 ? (
                <div className="py-12 text-center bg-white border border-dashed border-[#b9ddd5] rounded-xl px-4">
                  <History className="w-8 h-8 text-[#86aaa6] mx-auto mb-2" />
                  <div className="text-sm font-semibold text-[#12343a]">
                    {tx('No promotion history recorded yet', 'এখনো কোনো প্রমোশন হিস্ট্রি নেই')}
                  </div>
                  <p className="text-xs text-[#4c726d] mt-1">
                    {tx(
                      'Every batch promoted from With Merit or Without Merit is automatically logged here.',
                      'মেধাক্রমসহ বা মেধাক্রম ছাড়া থেকে প্রমোট করলে তা এখানে স্বয়ংক্রিয়ভাবে সংরক্ষিত হবে।'
                    )}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {batches.map((b) => (
                    <div
                      key={b.id}
                      className={`bg-white rounded-xl border p-3.5 transition-colors ${
                        b.reverted ? 'border-slate-200 opacity-80' : 'border-[#b9ddd5]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                                b.mode === 'with-merit'
                                  ? 'bg-[#e1f5f0] text-[#075a54] border border-[#98d9cc]'
                                  : 'bg-sky-50 text-sky-800 border border-sky-200'
                              }`}
                            >
                              {b.mode === 'with-merit' ? (
                                <Award className="w-3 h-3" />
                              ) : (
                                <ArrowUpRight className="w-3 h-3" />
                              )}
                              <span>
                                {b.mode === 'with-merit'
                                  ? tx('With Merit', 'মেধাক্রমসহ')
                                  : tx('Without Merit', 'মেধাক্রম ছাড়া')}
                              </span>
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold font-mono-num">
                              {b.items.length} {tx('students', 'জন')}
                            </span>
                            {b.reverted ? (
                              <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-700 text-[11px] font-semibold">
                                {tx('Reverted', 'পুশব্যাক করা হয়েছে')}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                                <CheckCircle2 className="w-3 h-3" />
                                {tx('Active Snapshot', 'সক্রিয় স্ন্যাপশট')}
                              </span>
                            )}
                          </div>

                          <div className="text-[13px] font-semibold text-[#12343a] flex flex-wrap items-center gap-1.5">
                            <span>{b.fromSummary}</span>
                            <ArrowRight className="w-3.5 h-3.5 text-[#0f8f7f] shrink-0" />
                            <span className="text-[#075a54]">{b.toSummary}</span>
                            {b.target.group && b.target.group !== 'Common' && (
                              <span className="text-[11px] font-medium text-[#4c726d]">
                                ({b.target.group})
                              </span>
                            )}
                          </div>

                          <div className="text-[11px] text-[#6b8b87] mt-0.5 font-mono-num">
                            {formatPromoDateTime(b.createdAt)}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleExcel(b)}
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-[11.5px] font-semibold cursor-pointer"
                            title="Export Excel"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5" />
                            <span>Excel</span>
                          </button>
                          <button
                            type="button"
                            disabled={pdfBusyId === b.id}
                            onClick={() => void handlePdf(b)}
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#b9ddd5] bg-[#eef8f5] text-[#075a54] hover:bg-[#d8f3ec] text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
                            title="Export PDF Notice"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>{pdfBusyId === b.id ? '...' : 'PDF'}</span>
                          </button>
                          {onRevertBatch && !b.reverted && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onRevertBatch(b);
                              }}
                              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 text-[11.5px] font-semibold cursor-pointer"
                              title="Revert batch"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{tx('Revert', 'ফিরিয়ে আনুন')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
