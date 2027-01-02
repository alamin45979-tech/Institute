import React from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Award,
  CheckCircle2,
  History,
  Undo2,
  Users,
  XCircle,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import type { StudentPromoScreenId } from '../lib/studentPromoShared';

export interface PromoSummaryStats {
  scopeLabel?: string;
  total: number;
  selected: number;
  passed?: number;
  failed?: number;
  conditional?: number;
  hasSnapshot?: number;
  noSnapshot?: number;
  historyCount?: number;
}

interface StudentPromoTabsBarProps {
  activeMode: StudentPromoScreenId;
  stats: PromoSummaryStats;
  onSwitchTab?: (screen: StudentPromoScreenId) => void;
  onOpenHistory?: () => void;
  onQuickFilter?: (key: string) => void;
}

const PROMO_TABS: Array<{
  id: StudentPromoScreenId;
  en: string;
  bn: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'stu-promo-merit', en: 'With Merit', bn: 'মেধাক্রমসহ', icon: Award },
  { id: 'stu-promo-without', en: 'Without Merit', bn: 'মেধাক্রম ছাড়া', icon: ArrowUpRight },
  { id: 'stu-promo-pushback', en: 'Pushback', bn: 'পুশব্যাক', icon: Undo2 },
];

export const StudentPromoTabsBar: React.FC<StudentPromoTabsBarProps> = ({
  activeMode,
  stats,
  onSwitchTab,
  onOpenHistory,
  onQuickFilter,
}) => {
  const { tx } = useLanguage();

  return (
    <div className="mb-4 bg-white border border-[#b9ddd5] rounded-2xl p-3 sm:p-3.5 shadow-2xs space-y-2.5">
      {/* Row 1: 3 Instant 1-Click Promotion Tabs + History Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {PROMO_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                disabled={!onSwitchTab && !active}
                onClick={() => onSwitchTab?.(tab.id)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer border whitespace-nowrap ${
                  active
                    ? 'text-white border-transparent shadow-xs'
                    : 'bg-[#f4fbf9] border-[#b9ddd5] text-[#12343a] hover:bg-[#eef8f5] hover:border-[#0f8f7f]/50'
                }`}
                style={
                  active
                    ? { background: 'linear-gradient(135deg, #03312f, #0f8f7f)' }
                    : undefined
                }
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tx(tab.en, tab.bn)}</span>
              </button>
            );
          })}
        </div>

        {onOpenHistory && (
          <button
            type="button"
            onClick={onOpenHistory}
            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[#b9ddd5] bg-[#f4fbf9] text-[#075a54] hover:bg-[#e1f5f0] transition-colors cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            <span>{tx('Promotion History', 'প্রমোশন হিস্ট্রি')}</span>
            {typeof stats.historyCount === 'number' && (
              <span className="px-1.5 py-0.5 rounded-md bg-[#075a54] text-white text-[10.5px] font-bold leading-none font-mono-num">
                {stats.historyCount}
              </span>
            )}
          </button>
        )}
      </div>

      {/* Row 2: Live Summary Strip */}
      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#b9ddd5]/60 text-[11px]">
        <span className="px-2 py-0.5 rounded-md bg-[#eef8f5] border border-[#b9ddd5] text-[#075a54] font-semibold">
          {stats.scopeLabel || tx('Select a class', 'শ্রেণি নির্বাচন করুন')}
        </span>

        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-slate-700 font-medium font-mono-num">
          <Users className="w-3 h-3 text-slate-500" />
          <span>
            {tx('Total', 'মোট')}: <strong>{stats.total}</strong>
          </span>
        </span>

        {typeof stats.passed === 'number' && (
          <button
            type="button"
            onClick={() => onQuickFilter?.('passed')}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100 font-medium font-mono-num cursor-pointer"
          >
            <CheckCircle2 className="w-3 h-3" />
            <span>
              {tx('Passed', 'পাস')}: <strong>{stats.passed}</strong>
            </span>
          </button>
        )}

        {typeof stats.failed === 'number' && (
          <button
            type="button"
            onClick={() => onQuickFilter?.('failed')}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-medium font-mono-num cursor-pointer ${
              stats.failed > 0
                ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                : 'bg-slate-50 border-slate-200 text-slate-600'
            }`}
          >
            <XCircle className="w-3 h-3" />
            <span>
              {tx('Failed', 'ফেল')}: <strong>{stats.failed}</strong>
            </span>
          </button>
        )}

        {typeof stats.conditional === 'number' && stats.conditional > 0 && (
          <button
            type="button"
            onClick={() => onQuickFilter?.('conditional')}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100 font-medium font-mono-num cursor-pointer"
          >
            <AlertTriangle className="w-3 h-3" />
            <span>
              {tx('1–2 Fail', 'শর্তসাপেক্ষ')}: <strong>{stats.conditional}</strong>
            </span>
          </button>
        )}

        {typeof stats.hasSnapshot === 'number' && (
          <button
            type="button"
            onClick={() => onQuickFilter?.('has-snapshot')}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100 font-medium font-mono-num cursor-pointer"
          >
            <CheckCircle2 className="w-3 h-3" />
            <span>
              {tx('Snapshot Ready', 'স্ন্যাপশট আছে')}: <strong>{stats.hasSnapshot}</strong>
            </span>
          </button>
        )}

        {typeof stats.noSnapshot === 'number' && stats.noSnapshot > 0 && (
          <button
            type="button"
            onClick={() => onQuickFilter?.('no-snapshot')}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100 font-medium font-mono-num cursor-pointer"
          >
            <AlertTriangle className="w-3 h-3" />
            <span>
              {tx('Manual Only', 'স্ন্যাপশট নেই')}: <strong>{stats.noSnapshot}</strong>
            </span>
          </button>
        )}

        <span className="px-2 py-0.5 rounded-md bg-[#e1f5f0] border border-[#98d9cc] text-[#075a54] font-semibold font-mono-num">
          {tx('Selected', 'নির্বাচিত')}: {stats.selected}
        </span>
      </div>
    </div>
  );
};
