import React, { useMemo } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  ImageOff,
  Languages,
  PhoneOff,
  ToggleRight,
  UserCog,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import {
  computeStudentDataHealth,
  loadSharedUpdateFilter,
  type StudentUpdateScreenId,
} from '../lib/studentUpdateShared';
import type { StudentRecord } from '../types/portal';

interface StudentUpdateTabsBarProps {
  instituteId: string;
  activeMode: StudentUpdateScreenId;
  students: StudentRecord[];
  onSwitchTab: (screen: StudentUpdateScreenId) => void;
}

const UPDATE_TABS: Array<{
  id: StudentUpdateScreenId;
  en: string;
  bn: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'stu-update-basic', en: 'Basic Info', bn: 'মৌলিক তথ্য', icon: UserCog },
  { id: 'stu-update-academic', en: 'Academic', bn: 'একাডেমিক', icon: BookOpenCheck },
  { id: 'stu-update-id', en: 'Student ID', bn: 'শিক্ষার্থী আইডি', icon: CreditCard },
  { id: 'stu-update-other', en: 'Other Info', bn: 'অন্যান্য তথ্য', icon: ClipboardList },
  { id: 'stu-update-status', en: 'Status', bn: 'স্ট্যাটাস', icon: ToggleRight },
];

export const StudentUpdateTabsBar: React.FC<StudentUpdateTabsBarProps> = ({
  instituteId,
  activeMode,
  students,
  onSwitchTab,
}) => {
  const { tx } = useLanguage();
  const saved = useMemo(() => loadSharedUpdateFilter(instituteId), [instituteId, activeMode]);

  const scopedStudents = useMemo(() => {
    if (!saved?.comboKey) return students;
    const [cls, sh, sec] = saved.comboKey.split('|||');
    if (!cls || !sec) return students;
    const matched = students.filter(
      (s) =>
        (!saved.year || s.academicYear === saved.year) &&
        (!saved.dept || s.department === saved.dept) &&
        s.className === cls &&
        (!sh || s.shift === sh) &&
        s.section === sec
    );
    return matched.length > 0 ? matched : students;
  }, [saved, students]);

  const health = useMemo(() => computeStudentDataHealth(scopedStudents), [scopedStudents]);
  const scopeLabel = saved?.comboKey ? saved.comboKey.split('|||').join(' - ') : tx('All Classes', 'সকল শ্রেণি');

  return (
    <div className="mb-4 bg-white border border-[#b9ddd5] rounded-2xl p-3 sm:p-3.5 shadow-2xs space-y-2.5">
      {/* Row 1: 5 Instant 1-Click Update Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {UPDATE_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeMode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSwitchTab(tab.id)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer border whitespace-nowrap ${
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

      {/* Row 2: Compact Live Data Health Summary Strip */}
      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#b9ddd5]/60 text-[11px]">
        <span className="px-2 py-0.5 rounded-md bg-[#eef8f5] border border-[#b9ddd5] text-[#075a54] font-semibold">
          {scopeLabel}
        </span>
        <span className="px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-slate-700 font-medium font-mono-num">
          {tx('Total', 'মোট')}: <strong>{health.total}</strong>
        </span>
        <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium font-mono-num">
          {tx('Active', 'অ্যাকটিভ')}: <strong>{health.active}</strong>
        </span>
        {health.inactive > 0 && (
          <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-300 text-slate-700 font-medium font-mono-num">
            {tx('Inactive', 'ইনঅ্যাকটিভ')}: <strong>{health.inactive}</strong>
          </span>
        )}
        <button
          type="button"
          onClick={() => onSwitchTab('stu-update-basic')}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-medium font-mono-num cursor-pointer ${
            health.missingPhoto > 0
              ? 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
              : 'bg-emerald-50/60 border-emerald-200 text-emerald-700'
          }`}
        >
          {health.missingPhoto > 0 ? <ImageOff className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
          <span>{tx('No Photo', 'ছবি নেই')}: {health.missingPhoto}</span>
        </button>
        <button
          type="button"
          onClick={() => onSwitchTab('stu-update-basic')}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-medium font-mono-num cursor-pointer ${
            health.missingNameBn > 0
              ? 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
              : 'bg-emerald-50/60 border-emerald-200 text-emerald-700'
          }`}
        >
          {health.missingNameBn > 0 ? <Languages className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
          <span>{tx('No BN Name', 'বাংলা নাম নেই')}: {health.missingNameBn}</span>
        </button>
        <button
          type="button"
          onClick={() => onSwitchTab('stu-update-basic')}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-medium font-mono-num cursor-pointer ${
            health.missingPhone > 0
              ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
              : 'bg-emerald-50/60 border-emerald-200 text-emerald-700'
          }`}
        >
          {health.missingPhone > 0 ? <PhoneOff className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
          <span>{tx('Bad/No Phone', 'মোবাইল নেই')}: {health.missingPhone}</span>
        </button>
        {health.invalidId > 0 && (
          <button
            type="button"
            onClick={() => onSwitchTab('stu-update-id')}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100 font-medium font-mono-num cursor-pointer"
          >
            <AlertCircle className="w-3 h-3" />
            <span>{tx('Bad ID', 'ভুল আইডি')}: {health.invalidId}</span>
          </button>
        )}
      </div>
    </div>
  );
};
