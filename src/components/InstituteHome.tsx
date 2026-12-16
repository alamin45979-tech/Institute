import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Mail,
  MapPin,
  MessageSquareText,
  Settings2,
  User as UserIcon,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import type {
  AcademicMasterPayload,
  CalendarHoliday,
  CalendarPayload,
  Institute,
  MemberRole,
  ScreenId,
} from '../types/portal';

interface InstituteHomeProps {
  institute: Institute;
  currentEmail: string;
  currentDisplayName: string;
  currentRole: MemberRole | 'superadmin';
  isSupportMode: boolean;
  userPhotoUrl?: string;
  canEditSettings: boolean;
  canAccessSms: boolean;
  masterConfig: AcademicMasterPayload | null;
  calendarConfig: CalendarPayload | null;
  onNavigate: (screen: ScreenId) => void;
}

const MONTH_SHORT_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_SHORT_BN = ['জানু', 'ফেব', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'];

const MONTH_FULL_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const MONTH_FULL_BN = [
  'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
  'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
];

const WEEKDAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_BN = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];

function formatDateIso(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'IP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export const InstituteHome: React.FC<InstituteHomeProps> = ({
  institute,
  currentEmail,
  currentDisplayName,
  currentRole,
  isSupportMode,
  userPhotoUrl,
  canEditSettings,
  canAccessSms,
  masterConfig,
  calendarConfig,
  onNavigate,
}) => {
  const { lang, tx } = useLanguage();
  const now = new Date();
  const todayIso = formatDateIso(now.getFullYear(), now.getMonth(), now.getDate());

  const configuredYear = Number(calendarConfig?.year || masterConfig?.activeYear || now.getFullYear());
  const baseYear = Number.isFinite(configuredYear) && configuredYear > 1900 ? configuredYear : now.getFullYear();

  const [viewYear, setViewYear] = useState<number>(
    now.getFullYear() === baseYear ? now.getFullYear() : baseYear
  );
  const [viewMonth, setViewMonth] = useState<number>(
    now.getFullYear() === baseYear ? now.getMonth() : 0
  );

  const weekendSet = useMemo(
    () => new Set<number>(calendarConfig?.weekends ?? [5, 6]),
    [calendarConfig?.weekends]
  );

  const holidayMap = useMemo(() => {
    const map = new Map<string, CalendarHoliday>();
    for (const h of calendarConfig?.holidays ?? []) {
      map.set(h.date, h);
    }
    return map;
  }, [calendarConfig?.holidays]);

  const yearSummary = useMemo(() => {
    let workingDays = 0;
    let weekends = 0;
    let publicHolidays = 0;
    let customHolidays = 0;

    const start = new Date(baseYear, 0, 1);
    const end = new Date(baseYear, 11, 31);

    for (let cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
      const iso = formatDateIso(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
      const holiday = holidayMap.get(iso);

      if (holiday?.type === 'Public Holiday') {
        publicHolidays += 1;
      } else if (holiday?.type === 'Custom Holiday') {
        customHolidays += 1;
      } else if (holiday?.type === 'Event') {
        if (weekendSet.has(cursor.getDay())) {
          weekends += 1;
        } else {
          workingDays += 1;
        }
      } else if (weekendSet.has(cursor.getDay())) {
        weekends += 1;
      } else {
        workingDays += 1;
      }
    }

    return { workingDays, weekends, publicHolidays, customHolidays };
  }, [baseYear, holidayMap, weekendSet]);

  const calendarCells = useMemo(() => {
    const firstDayWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ day: number | null; iso: string | null }> = [];

    for (let i = 0; i < firstDayWeekday; i += 1) {
      cells.push({ day: null, iso: null });
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      cells.push({ day, iso: formatDateIso(viewYear, viewMonth, day) });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ day: null, iso: null });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const monthlyEvents = useMemo(() => {
    const monthPrefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-`;
    return (calendarConfig?.holidays ?? [])
      .filter((h) => h.date.startsWith(monthPrefix))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [calendarConfig?.holidays, viewYear, viewMonth]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const roleLabel = useMemo(() => {
    if (isSupportMode || currentRole === 'superadmin') return tx('Super Admin (Support)', 'সুপার অ্যাডমিন (সহায়তা)');
    if (currentRole === 'admin') return tx('Principal / Admin', 'প্রিন্সিপাল / অ্যাডমিন');
    if (currentRole === 'teacher') return tx('Teacher', 'শিক্ষক');
    if (currentRole === 'accountant') return tx('Accountant', 'হিসাবরক্ষক');
    return tx('Office Staff', 'অফিস স্টাফ');
  }, [currentRole, isSupportMode, tx]);

  const monthShortList = lang === 'bn' ? MONTH_SHORT_BN : MONTH_SHORT_EN;
  const monthFullList = lang === 'bn' ? MONTH_FULL_BN : MONTH_FULL_EN;
  const weekdayList = lang === 'bn' ? WEEKDAY_BN : WEEKDAY_EN;

  const smsRateFormatted = Number.isFinite(institute.smsRate)
    ? institute.smsRate.toFixed(2)
    : '0.40';
  const userInitials = getInitials(currentDisplayName || institute.principalName || institute.name);
  const calendarIsUnconfigured =
    (calendarConfig?.holidays.length ?? 0) === 0 || (calendarConfig?.weekends.length ?? 0) === 0;
  const resolvedUserPhoto =
    userPhotoUrl ||
    (currentRole === 'admin' || currentRole === 'superadmin' || isSupportMode
      ? institute.principalPhotoUrl
      : '');

  const translateHolidayType = (type: CalendarHoliday['type']) => {
    if (type === 'Public Holiday') return tx('Public Holiday', 'সরকারি ছুটি');
    if (type === 'Custom Holiday') return tx('Custom Holiday', 'প্রতিষ্ঠানের ছুটি');
    return tx('Event', 'অনুষ্ঠান / ইভেন্ট');
  };

  return (
    <div className="space-y-5">
      {/* Row 1: Institute Profile & Logged-in User Profile (Matches Reference Home) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-stretch">
        {/* Institute Profile Card */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex items-center gap-3.5 sm:gap-4 min-w-0">
          {institute.logoDataUrl ? (
            <img
              src={institute.logoDataUrl}
              alt={`${institute.name} logo`}
              referrerPolicy="no-referrer"
              className="w-14 h-14 sm:w-20 sm:h-20 rounded-xl object-cover border border-slate-200 bg-white shrink-0"
            />
          ) : (
            <div className="w-14 h-14 sm:w-20 sm:h-20 rounded-xl bg-gradient-to-br from-[#1e40af] to-[#2563eb] text-white font-bold text-lg sm:text-2xl flex items-center justify-center shrink-0 tracking-tight">
              {institute.logoInitials}
            </div>
          )}
          <div className="min-w-0 space-y-1 sm:space-y-1.5">
            <div className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-[11px] font-bold font-mono-num text-[#2563eb] tracking-wide">
              {tx('ID:', 'আইডি:')} {institute.code}
            </div>
            <h1 className="text-base sm:text-xl font-bold text-slate-900 leading-snug break-words">
              {lang === 'bn' && institute.nameBn ? institute.nameBn : institute.name}
            </h1>
            {(institute.address || institute.upazila || institute.district) && (
              <div className="text-xs text-slate-500 flex items-start gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                <span className="break-words">
                  {[institute.address, institute.upazila, institute.district]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Logged-in User / Role Profile Card */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex items-center gap-3.5 min-w-0">
          {resolvedUserPhoto ? (
            <img
              src={resolvedUserPhoto}
              alt={currentDisplayName}
              referrerPolicy="no-referrer"
              className="w-12 h-12 sm:w-14 sm:h-14 rounded-full object-cover border border-blue-200 bg-white shrink-0"
            />
          ) : (
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-blue-50 border border-blue-200 text-[#1e40af] font-bold text-sm sm:text-base flex items-center justify-center shrink-0">
              {userInitials}
            </div>
          )}
          <div className="min-w-0 space-y-1">
            <div className="text-base font-bold text-slate-900 truncate">
              {currentDisplayName}
            </div>
            <div className="text-xs font-medium text-[#2563eb] flex items-center gap-1.5">
              <UserIcon className="w-3.5 h-3.5 shrink-0" />
              <span>{roleLabel}</span>
            </div>
            <div className="text-xs text-slate-500 flex items-center gap-1.5 truncate">
              <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate">{currentEmail}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Two SMS Balance Cards (Matches Reference Home) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => canAccessSms && onNavigate('msg-sms')}
          disabled={!canAccessSms}
          className={`text-left bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex items-center gap-3.5 sm:gap-4 transition-colors ${
            canAccessSms ? 'hover:border-[#2563eb] cursor-pointer' : 'cursor-default'
          }`}
        >
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-violet-50 text-violet-700 flex items-center justify-center shrink-0">
            <MessageSquareText className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-500">
              {tx('SMS Balance (Masking)', 'এসএমএস ব্যালেন্স (মাস্কিং)')}
            </div>
            <div className="text-xl sm:text-2xl font-bold text-slate-900 mt-0.5 tabular-nums font-mono-num">
              {institute.smsBalanceMasking.toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => canAccessSms && onNavigate('msg-sms')}
          disabled={!canAccessSms}
          className={`text-left bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 sm:gap-4 transition-colors ${
            canAccessSms ? 'hover:border-[#2563eb] cursor-pointer' : 'cursor-default'
          }`}
        >
          <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-violet-50 text-violet-700 flex items-center justify-center shrink-0">
              <MessageSquareText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-500">
                {tx('SMS Balance (Non-masking)', 'এসএমএস ব্যালেন্স (নন-মাস্কিং)')}
              </div>
              <div className="text-xl sm:text-2xl font-bold text-slate-900 mt-0.5 tabular-nums font-mono-num">
                {institute.smsBalanceNonMasking.toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </div>
            </div>
          </div>
          <div className="px-2.5 py-1 rounded-md bg-slate-100 text-[11px] font-medium text-slate-600 font-mono-num tabular-nums shrink-0">
            {tx('Rate:', 'রেট:')} {smsRateFormatted} {tx('BDT', 'টাকা')}
          </div>
        </button>
      </div>

      {/* Row 3: Interactive Academic Calendar + Monthly Events */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-5 items-start">
        {/* Calendar Main Panel */}
        <div className="xl:col-span-8 bg-white border border-slate-200 rounded-xl p-3.5 sm:p-5 space-y-4">
          {/* Calendar Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-[#2563eb]" />
              <h2 className="text-base font-bold text-slate-900">
                {tx('Academic Calendar', 'একাডেমিক ক্যালেন্ডার')}
              </h2>
            </div>

            {canEditSettings && (
              <button
                type="button"
                onClick={() => onNavigate('ms-academic-calendar')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#2563eb] bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>{tx('Configure', 'সেটআপ করুন')}</span>
              </button>
            )}
          </div>

          {/* 4 Annual Summary Counters */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-3">
              <div className="text-xs font-medium text-emerald-700">
                {tx('Working Days', 'কর্মদিবস')}
              </div>
              <div className="text-xl font-bold text-emerald-700 mt-1 tabular-nums font-mono-num">
                {yearSummary.workingDays}
              </div>
            </div>
            <div className="bg-rose-50/70 border border-rose-200 rounded-lg p-3">
              <div className="text-xs font-medium text-rose-700">
                {tx('Weekends', 'সাপ্তাহিক ছুটি')}
              </div>
              <div className="text-xl font-bold text-rose-700 mt-1 tabular-nums font-mono-num">
                {yearSummary.weekends}
              </div>
            </div>
            <div className="bg-sky-50/70 border border-sky-200 rounded-lg p-3">
              <div className="text-xs font-medium text-sky-700">
                {tx('Public Holidays', 'সরকারি ছুটি')}
              </div>
              <div className="text-xl font-bold text-sky-700 mt-1 tabular-nums font-mono-num">
                {yearSummary.publicHolidays}
              </div>
            </div>
            <div className="bg-orange-50/70 border border-orange-200 rounded-lg p-3">
              <div className="text-xs font-medium text-orange-700">
                {tx('Custom Holidays', 'অন্যান্য ছুটি')}
              </div>
              <div className="text-xl font-bold text-orange-700 mt-1 tabular-nums font-mono-num">
                {yearSummary.customHolidays}
              </div>
            </div>
          </div>

          {/* Configuration Notice */}
          <div className="bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-800">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              {calendarIsUnconfigured
                ? tx(
                    'Notice: Ensure the Academic Calendar is configured to avoid discrepancies in student attendance records.',
                    'লক্ষ্য করুন: শিক্ষার্থীদের হাজিরা হিসাব নির্ভুল রাখতে একাডেমিক ক্যালেন্ডারে সাপ্তাহিক ও সরকারি ছুটি সেটআপ করুন।'
                  )
                : tx(
                    `Notice: Weekends and holidays for ${baseYear} are active in the academic calendar.`,
                    `লক্ষ্য করুন: ${baseYear} সালের সাপ্তাহিক ও সরকারি ছুটির তালিকা ক্যালেন্ডারে সক্রিয় রয়েছে।`
                  )}
            </span>
          </div>

          {/* Calendar Card Box (Month Nav + Grid + Bottom Jan-Dec Strip) */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            {/* Month Navigation Controls */}
            <div className="px-3 sm:px-4 py-2.5 sm:py-3 flex items-center justify-between gap-3 border-b border-slate-200 bg-white">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  className="min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 p-1.5 flex items-center justify-center border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 transition-colors"
                  aria-label={tx('Previous month', 'আগের মাস')}
                >
                  <ChevronLeft className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  className="min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 p-1.5 flex items-center justify-center border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 transition-colors"
                  aria-label={tx('Next month', 'পরের মাস')}
                >
                  <ChevronRight className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                </button>
              </div>
              <h3 className="text-sm font-bold text-slate-900 tabular-nums">
                {monthFullList[viewMonth]} {viewYear}
              </h3>
            </div>

            {/* Monthly Calendar Grid */}
            <div>
              <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200">
                {weekdayList.map((dayName) => (
                  <div
                    key={dayName}
                    className="py-2 px-0.5 sm:px-1 text-center text-[10px] sm:text-[11px] font-bold text-slate-500 border-r border-slate-200 last:border-r-0 truncate"
                  >
                    {dayName}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7">
                {calendarCells.map((cell, idx) => {
                  if (!cell.day || !cell.iso) {
                    return (
                      <div
                        key={`empty-${idx}`}
                        className="min-h-[48px] sm:min-h-[70px] bg-slate-50/50 border-r border-b border-slate-100 last:border-r-0"
                      />
                    );
                  }

                  const dateObj = new Date(viewYear, viewMonth, cell.day);
                  const isToday = cell.iso === todayIso;
                  const holiday = holidayMap.get(cell.iso);
                  const isWeekend = weekendSet.has(dateObj.getDay());

                  let cellBg = 'bg-white';
                  let labelText = tx('Working Day', 'কর্মদিবস');
                  let labelColor = 'bg-emerald-50 text-emerald-700';
                  let dotColor = 'bg-emerald-500';

                  if (holiday?.type === 'Public Holiday') {
                    cellBg = 'bg-sky-50/60';
                    labelText = holiday.title;
                    labelColor = 'bg-sky-100 text-sky-800';
                    dotColor = 'bg-sky-600';
                  } else if (holiday?.type === 'Custom Holiday') {
                    cellBg = 'bg-orange-50/60';
                    labelText = holiday.title;
                    labelColor = 'bg-orange-100 text-orange-800';
                    dotColor = 'bg-orange-500';
                  } else if (holiday?.type === 'Event') {
                    cellBg = 'bg-blue-50/60';
                    labelText = holiday.title;
                    labelColor = 'bg-blue-100 text-blue-800';
                    dotColor = 'bg-[#2563eb]';
                  } else if (isWeekend) {
                    cellBg = 'bg-rose-50/60';
                    labelText = tx('Weekend Holiday', 'সাপ্তাহিক ছুটি');
                    labelColor = 'bg-rose-100 text-rose-700';
                    dotColor = 'bg-rose-500';
                  }

                  return (
                    <div
                      key={cell.iso}
                      className={`min-h-[48px] sm:min-h-[70px] p-1 sm:p-1.5 border-r border-b border-slate-100 flex flex-col justify-between ${cellBg} ${
                        isToday ? 'ring-2 ring-inset ring-[#2563eb]' : ''
                      }`}
                      title={`${cell.iso} · ${labelText}`}
                    >
                      <div className="flex items-center justify-between gap-0.5 sm:gap-1">
                        {isToday ? (
                          <span className="hidden sm:inline text-[10px] font-bold text-[#2563eb] tracking-tight">
                            {tx('TODAY', 'আজ')}
                          </span>
                        ) : (
                          <span className="hidden sm:inline" />
                        )}
                        <span
                          className={`text-[11px] sm:text-xs font-semibold tabular-nums font-mono-num mx-auto sm:mx-0 ${
                            isToday ? 'text-[#2563eb] font-bold' : 'text-slate-700'
                          }`}
                        >
                          {cell.day}
                        </span>
                      </div>

                      <div className="sm:hidden flex items-center justify-center pb-0.5">
                        <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} aria-hidden="true" />
                      </div>
                      <div
                        className={`hidden sm:block mt-1 px-1 py-0.5 rounded text-[10px] font-medium truncate text-center ${labelColor}`}
                      >
                        {labelText}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Bottom Quick Month Selector Strip (Jan - Dec) */}
            <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-12 gap-1.5 bg-slate-50 p-2 border-t border-slate-200">
              {monthShortList.map((label, idx) => {
                const isSelected = viewMonth === idx;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setViewMonth(idx)}
                    className={`py-2 sm:py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${
                      isSelected
                        ? 'bg-[#2563eb] text-white border-[#2563eb]'
                        : 'bg-white text-slate-500 border-slate-200 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Monthly Events Sidebar Card (Matches Reference Home) */}
        <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <CalendarIcon className="w-4 h-4 text-[#2563eb]" />
            <h2 className="text-base font-bold text-slate-900">
              {tx('Monthly Events', 'মাসিক ইভেন্ট ও ছুটি')}
            </h2>
          </div>

          {monthlyEvents.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              {tx('No events this month.', 'এই মাসে কোনো ইভেন্ট বা ছুটি নেই।')}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {monthlyEvents.map((ev) => (
                <div key={ev.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{ev.title}</span>
                    <span className="text-xs font-mono-num text-slate-500 shrink-0 tabular-nums">
                      {ev.date}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">{translateHolidayType(ev.type)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
