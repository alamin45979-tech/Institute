import React, { useMemo } from 'react';
import {
  BarChart3,
  BookOpen,
  Building2,
  ClipboardList,
  Layers,
  Users,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import {
  computeReportKpis,
  type StudentReportScreenId,
} from '../lib/studentReportShared';
import type { StudentRecord } from '../types/portal';

interface StudentReportTabsBarProps {
  activeMode: StudentReportScreenId;
  students: StudentRecord[];
  yearFilter?: string;
  onSwitchTab?: (screen: StudentReportScreenId) => void;
}

const REPORT_TABS: Array<{
  id: StudentReportScreenId;
  en: string;
  bn: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'stu-rep-total', en: 'Total Summary', bn: 'মোট সারাংশ', icon: BarChart3 },
  { id: 'stu-rep-gender', en: 'Gender Summary', bn: 'লিঙ্গভিত্তিক', icon: Users },
  { id: 'stu-rep-religion', en: 'Religion Summary', bn: 'ধর্মভিত্তিক', icon: BookOpen },
  { id: 'stu-rep-list', en: 'Student List', bn: 'শিক্ষার্থী তালিকা', icon: ClipboardList },
];

export const StudentReportTabsBar: React.FC<StudentReportTabsBarProps> = ({
  activeMode,
  students,
  yearFilter,
  onSwitchTab,
}) => {
  const { tx } = useLanguage();
  const kpi = useMemo(() => computeReportKpis(students, yearFilter), [students, yearFilter]);

  return (
    <div className="mb-4 bg-white border border-[#b9ddd5] rounded-2xl p-3 sm:p-3.5 shadow-2xs space-y-2.5">
      {/* Row 1: 4 Instant 1-Click Report Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {REPORT_TABS.map((tab) => {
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

      {/* Row 2: Live Demographic KPI Overview Strip */}
      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#b9ddd5]/60 text-[11px]">
        <span className="px-2 py-0.5 rounded-md bg-[#eef8f5] border border-[#b9ddd5] text-[#075a54] font-semibold">
          {yearFilter && yearFilter !== 'ALL' ? yearFilter : tx('All Years', 'সব বর্ষ')}
        </span>

        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-slate-800 font-medium font-mono-num">
          <Users className="w-3 h-3 text-slate-500" />
          <span>
            {tx('Active', 'সক্রিয়')}: <strong>{kpi.total}</strong>
          </span>
        </span>

        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-sky-800 font-medium font-mono-num">
          {tx('Boys', 'ছাত্র')}: <strong>{kpi.male}</strong> ({kpi.malePct}%)
        </span>

        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-pink-50 border border-pink-200 text-pink-800 font-medium font-mono-num">
          {tx('Girls', 'ছাত্রী')}: <strong>{kpi.female}</strong> ({kpi.femalePct}%)
        </span>

        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium font-mono-num">
          <Building2 className="w-3 h-3" />
          {tx('Classes', 'শ্রেণি')}: <strong>{kpi.classesCount}</strong>
        </span>

        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 border border-teal-200 text-teal-800 font-medium font-mono-num">
          <Layers className="w-3 h-3" />
          {tx('Sections', 'শাখা')}: <strong>{kpi.sectionsCount}</strong>
        </span>

        <span className="px-2 py-0.5 rounded-md bg-amber-50/70 border border-amber-200 text-amber-900 font-medium font-mono-num">
          {tx('Islam', 'ইসলাম')}: {kpi.islam} · {tx('Hindu', 'হিন্দু')}: {kpi.hinduism}
          {kpi.christianity > 0 ? ` · ${tx('Chr.', 'খ্রিস্ট.')}: ${kpi.christianity}` : ''}
          {kpi.buddhism > 0 ? ` · ${tx('Bud.', 'বৌদ্ধ')}: ${kpi.buddhism}` : ''}
        </span>
      </div>
    </div>
  );
};
