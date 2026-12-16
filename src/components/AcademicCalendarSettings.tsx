import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import { saveAcademicConfig } from '../services/portalService';
import type {
  AcademicMasterPayload,
  CalendarHoliday,
  CalendarPayload,
} from '../types/portal';

interface AcademicCalendarSettingsProps {
  instituteId: string;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  calendarConfig: CalendarPayload;
  onCalendarUpdated: (next: CalendarPayload) => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

const WEEKDAY_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_BN = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];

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

function formatDateIso(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export const AcademicCalendarSettings: React.FC<AcademicCalendarSettingsProps> = ({
  instituteId,
  currentUid,
  canEdit,
  masterConfig,
  calendarConfig,
  onCalendarUpdated,
  onToast,
}) => {
  const { lang, tx } = useLanguage();
  const now = new Date();
  const todayIso = formatDateIso(now.getFullYear(), now.getMonth(), now.getDate());

  const initialYearNum = Number(calendarConfig.year || masterConfig.activeYear || now.getFullYear());
  const safeConfiguredYear =
    Number.isFinite(initialYearNum) && initialYearNum > 1900 ? initialYearNum : now.getFullYear();

  const [selectedYear, setSelectedYear] = useState<string>(String(safeConfiguredYear));
  const [viewMonth, setViewMonth] = useState<number>(
    now.getFullYear() === safeConfiguredYear ? now.getMonth() : 0
  );
  const [selectedDate, setSelectedDate] = useState<string>(
    now.getFullYear() === safeConfiguredYear
      ? todayIso
      : `${safeConfiguredYear}-01-01`
  );

  const [saving, setSaving] = useState(false);

  // Add / Edit Holiday Form State
  const [entryMode, setEntryMode] = useState<'single' | 'range'>('single');
  const [holDate, setHolDate] = useState<string>(
    now.getFullYear() === safeConfiguredYear ? todayIso : `${safeConfiguredYear}-05-01`
  );
  const [holEndDate, setHolEndDate] = useState<string>(
    now.getFullYear() === safeConfiguredYear ? todayIso : `${safeConfiguredYear}-05-03`
  );
  const [holTitle, setHolTitle] = useState('');
  const [holType, setHolType] = useState<CalendarHoliday['type']>('Public Holiday');
  const [editingHolidayId, setEditingHolidayId] = useState<string | null>(null);

  // Filter holidays table
  const [filterType, setFilterType] = useState<'ALL' | CalendarHoliday['type']>('ALL');
  const [filterQuery, setFilterQuery] = useState('');

  const yearNum = useMemo(() => {
    const parsed = Number(selectedYear);
    return Number.isFinite(parsed) && parsed > 1900 ? parsed : now.getFullYear();
  }, [selectedYear, now]);

  const availableYears = useMemo(() => {
    const set = new Set<string>([
      ...masterConfig.academicYears,
      calendarConfig.year,
      String(now.getFullYear()),
      String(now.getFullYear() + 1),
    ]);
    return Array.from(set)
      .filter((y) => /^\d{4}$/.test(y))
      .sort((a, b) => a.localeCompare(b));
  }, [masterConfig.academicYears, calendarConfig.year, now]);

  const weekendSet = useMemo(
    () => new Set<number>(calendarConfig.weekends ?? [5, 6]),
    [calendarConfig.weekends]
  );

  const holidayMap = useMemo(() => {
    const map = new Map<string, CalendarHoliday>();
    for (const h of calendarConfig.holidays) {
      map.set(h.date, h);
    }
    return map;
  }, [calendarConfig.holidays]);

  // Annual summary calculated dynamically for selectedYear
  const yearSummary = useMemo(() => {
    let workingDays = 0;
    let weekends = 0;
    let publicHolidays = 0;
    let customHolidays = 0;
    let events = 0;

    const start = new Date(yearNum, 0, 1);
    const end = new Date(yearNum, 11, 31);

    for (let cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) {
      const iso = formatDateIso(cursor.getFullYear(), cursor.getMonth(), cursor.getDate());
      const holiday = holidayMap.get(iso);

      if (holiday?.type === 'Public Holiday') {
        publicHolidays += 1;
      } else if (holiday?.type === 'Custom Holiday') {
        customHolidays += 1;
      } else if (holiday?.type === 'Event') {
        events += 1;
        if (!weekendSet.has(cursor.getDay())) {
          workingDays += 1;
        }
      } else if (weekendSet.has(cursor.getDay())) {
        weekends += 1;
      } else {
        workingDays += 1;
      }
    }

    return { workingDays, weekends, publicHolidays, customHolidays, events };
  }, [yearNum, holidayMap, weekendSet]);

  const calendarCells = useMemo(() => {
    const firstDayWeekday = new Date(yearNum, viewMonth, 1).getDay();
    const daysInMonth = new Date(yearNum, viewMonth + 1, 0).getDate();
    const cells: Array<{ day: number | null; iso: string | null }> = [];

    for (let i = 0; i < firstDayWeekday; i += 1) {
      cells.push({ day: null, iso: null });
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      cells.push({ day, iso: formatDateIso(yearNum, viewMonth, day) });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ day: null, iso: null });
    }
    return cells;
  }, [yearNum, viewMonth]);

  const yearHolidays = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    return calendarConfig.holidays
      .filter((h) => h.date.startsWith(`${selectedYear}-`))
      .filter((h) => filterType === 'ALL' || h.type === filterType)
      .filter((h) => !q || h.title.toLowerCase().includes(q) || h.date.includes(q))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [calendarConfig.holidays, selectedYear, filterType, filterQuery]);

  const weekdayList = lang === 'bn' ? WEEKDAY_BN : WEEKDAY_EN;
  const monthShortList = lang === 'bn' ? MONTH_SHORT_BN : MONTH_SHORT_EN;
  const monthFullList = lang === 'bn' ? MONTH_FULL_BN : MONTH_FULL_EN;

  const translateHolidayType = (type: CalendarHoliday['type']) => {
    if (type === 'Public Holiday') return tx('Public Holiday', 'সরকারি ছুটি');
    if (type === 'Custom Holiday') return tx('Custom Holiday', 'প্রতিষ্ঠানের ছুটি');
    return tx('Event', 'অনুষ্ঠান / ইভেন্ট');
  };

  const persistCalendar = async (updated: CalendarPayload, successText: string) => {
    if (!canEdit) {
      onToast('error', tx('You have view-only permission for Master Settings.', 'আপনার শুধু দেখার অনুমতি রয়েছে, পরিবর্তনের অনুমতি নেই।'));
      return;
    }
    setSaving(true);
    try {
      await saveAcademicConfig(instituteId, 'calendar', currentUid, updated);
      onCalendarUpdated(updated);
      onToast('success', successText);
    } catch (err) {
      onToast(
        'error',
        err instanceof Error
          ? err.message
          : tx('Failed to save calendar changes.', 'ক্যালেন্ডারের তথ্য সেভ করা যায়নি।')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSetActiveYear = async (nextYear: string) => {
    setSelectedYear(nextYear);
    setHolDate(`${nextYear}-01-01`);
    setHolEndDate(`${nextYear}-01-03`);
    setSelectedDate(`${nextYear}-01-01`);
    if (nextYear === calendarConfig.year) return;
    await persistCalendar(
      { ...calendarConfig, year: nextYear },
      tx(`Active calendar year set to ${nextYear}.`, `সক্রিয় ক্যালেন্ডার বছর ${nextYear} সেট করা হয়েছে।`)
    );
  };

  const handleToggleWeekend = async (dayIdx: number) => {
    const exists = calendarConfig.weekends.includes(dayIdx);
    const nextWeekends = exists
      ? calendarConfig.weekends.filter((d) => d !== dayIdx)
      : [...calendarConfig.weekends, dayIdx].sort();
    await persistCalendar(
      { ...calendarConfig, weekends: nextWeekends },
      tx('Weekly off-days updated.', 'সাপ্তাহিক ছুটির দিন আপডেট করা হয়েছে।')
    );
  };

  const handleApplyWeekendPreset = async (days: number[], label: string) => {
    await persistCalendar(
      { ...calendarConfig, weekends: days },
      tx(`Weekend schedule set to ${label}.`, `সাপ্তাহিক ছুটি "${label}" সেট করা হয়েছে।`)
    );
  };

  const handleSelectCalendarDate = (iso: string) => {
    setSelectedDate(iso);
    const existing = holidayMap.get(iso);
    if (existing) {
      setEntryMode('single');
      setEditingHolidayId(existing.id);
      setHolDate(existing.date);
      setHolTitle(existing.title);
      setHolType(existing.type);
    } else {
      setEditingHolidayId(null);
      setHolDate(iso);
      setHolEndDate(iso);
      setHolTitle('');
    }
  };

  const handleSaveHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = holTitle.trim();
    if (!cleanTitle || !holDate) return;

    if (editingHolidayId) {
      const updatedList = calendarConfig.holidays
        .map((h) =>
          h.id === editingHolidayId
            ? { ...h, date: holDate, title: cleanTitle, type: holType }
            : h
        )
        .sort((a, b) => a.date.localeCompare(b.date));
      await persistCalendar(
        { ...calendarConfig, holidays: updatedList },
        tx('Calendar entry updated.', 'ছুটি/ইভেন্টের তথ্য আপডেট করা হয়েছে।')
      );
      setEditingHolidayId(null);
      setHolTitle('');
      return;
    }

    if (entryMode === 'single') {
      const filtered = calendarConfig.holidays.filter((h) => h.date !== holDate);
      const nextItem: CalendarHoliday = {
        id: `hol_${Date.now()}`,
        date: holDate,
        title: cleanTitle,
        type: holType,
      };
      const updatedList = [...filtered, nextItem].sort((a, b) => a.date.localeCompare(b.date));
      await persistCalendar(
        { ...calendarConfig, holidays: updatedList },
        tx('Holiday / event saved to calendar.', 'ছুটি / ইভেন্ট ক্যালেন্ডারে যুক্ত হয়েছে।')
      );
      setHolTitle('');
      setSelectedDate(holDate);
      return;
    }

    // Multi-day date range
    const start = new Date(`${holDate}T00:00:00`);
    const end = new Date(`${(holEndDate || holDate)}T00:00:00`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
      onToast(
        'error',
        tx('End date must be on or after the start date.', 'শেষের তারিখ শুরুর তারিখের সমান বা পরের হতে হবে।')
      );
      return;
    }

    const diffDays = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
    if (diffDays > 90) {
      onToast(
        'error',
        tx('Date range cannot exceed 90 days at once.', 'একসাথে সর্বোচ্চ ৯০ দিনের ছুটি যোগ করা যাবে।')
      );
      return;
    }

    const generatedDates = new Set<string>();
    const newEntries: CalendarHoliday[] = [];
    for (let i = 0; i < diffDays; i += 1) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const iso = formatDateIso(d.getFullYear(), d.getMonth(), d.getDate());
      generatedDates.add(iso);
      newEntries.push({
        id: `hol_${Date.now()}_${i}`,
        date: iso,
        title: cleanTitle,
        type: holType,
      });
    }

    const preserved = calendarConfig.holidays.filter((h) => !generatedDates.has(h.date));
    const updatedList = [...preserved, ...newEntries].sort((a, b) => a.date.localeCompare(b.date));
    await persistCalendar(
      { ...calendarConfig, holidays: updatedList },
      tx(
        `${newEntries.length} calendar days saved.`,
        `মোট ${newEntries.length} দিনের ছুটি ক্যালেন্ডারে যুক্ত হয়েছে।`
      )
    );
    setHolTitle('');
  };

  const handleDeleteHoliday = async (id: string) => {
    if (editingHolidayId === id) {
      setEditingHolidayId(null);
      setHolTitle('');
    }
    const updated: CalendarPayload = {
      ...calendarConfig,
      holidays: calendarConfig.holidays.filter((h) => h.id !== id),
    };
    await persistCalendar(
      updated,
      tx('Calendar entry removed.', 'ছুটি / ইভেন্ট মুছে ফেলা হয়েছে।')
    );
  };

  const handleLoadBdNationalPreset = async () => {
    const presets: Array<{ mmdd: string; title: string }> = [
      { mmdd: '02-21', title: 'International Mother Language Day' },
      { mmdd: '03-26', title: 'Independence & National Day' },
      { mmdd: '04-14', title: 'Pohela Boishakh' },
      { mmdd: '05-01', title: 'May Day' },
      { mmdd: '12-16', title: 'Victory Day' },
    ];
    const existingDates = new Set(calendarConfig.holidays.map((h) => h.date));
    const additions: CalendarHoliday[] = [];
    presets.forEach((p, idx) => {
      const iso = `${selectedYear}-${p.mmdd}`;
      if (!existingDates.has(iso)) {
        additions.push({
          id: `hol_bd_${selectedYear}_${idx}_${Date.now()}`,
          date: iso,
          title: p.title,
          type: 'Public Holiday',
        });
      }
    });

    if (additions.length === 0) {
      onToast(
        'success',
        tx(
          `Standard public holidays for ${selectedYear} are already in your calendar.`,
          `${selectedYear} সালের প্রধান সরকারি ছুটিগুলো আগে থেকেই যুক্ত আছে।`
        )
      );
      return;
    }

    const updatedList = [...calendarConfig.holidays, ...additions].sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    await persistCalendar(
      { ...calendarConfig, holidays: updatedList },
      tx(
        `Added ${additions.length} national holidays for ${selectedYear}.`,
        `${selectedYear} সালের ${additions.length}টি জাতীয় সরকারি ছুটি যোগ করা হয়েছে।`
      )
    );
  };

  const handleJumpToday = () => {
    const yr = String(now.getFullYear());
    setSelectedYear(yr);
    setViewMonth(now.getMonth());
    setSelectedDate(todayIso);
  };

  return (
    <div className="space-y-5">
      {/* Top Year & Summary Header (Reference Academic Calendar Style) */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-50 text-[#2563eb] flex items-center justify-center shrink-0">
              <CalendarDays className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {tx('Academic Calendar Setup', 'একাডেমিক ক্যালেন্ডার সেটআপ')}
              </h2>
              <p className="text-xs text-slate-500">
                {tx(
                  'Configure working days, weekly off-days, public holidays, and institute events.',
                  'প্রতিষ্ঠানের কর্মদিবস, সাপ্তাহিক ছুটি, সরকারি ও নিজস্ব ছুটি এবং ইভেন্ট নির্ধারণ করুন।'
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-medium text-slate-600">
              {tx('Calendar Year:', 'ক্যালেন্ডার বছর:')}
            </label>
            <select
              value={selectedYear}
              onChange={(e) => void handleSetActiveYear(e.target.value)}
              disabled={saving}
              className="px-3 py-1.5 text-xs font-mono-num font-semibold border border-slate-300 rounded-lg bg-white text-slate-900"
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
            {canEdit && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleLoadBdNationalPreset()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#2563eb] bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{tx('Add National Holidays', 'জাতীয় ছুটি যোগ করুন')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Annual Day Breakdown Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-3">
            <div className="text-xs font-medium text-emerald-800">
              {tx('Working Days', 'কর্মদিবস')}
            </div>
            <div className="text-xl font-bold text-emerald-950 mt-0.5 tabular-nums font-mono-num">
              {yearSummary.workingDays}
            </div>
          </div>
          <div className="bg-rose-50/70 border border-rose-200 rounded-lg p-3">
            <div className="text-xs font-medium text-rose-800">
              {tx('Weekends', 'সাপ্তাহিক ছুটি')}
            </div>
            <div className="text-xl font-bold text-rose-950 mt-0.5 tabular-nums font-mono-num">
              {yearSummary.weekends}
            </div>
          </div>
          <div className="bg-sky-50/70 border border-sky-200 rounded-lg p-3">
            <div className="text-xs font-medium text-sky-800">
              {tx('Public Holidays', 'সরকারি ছুটি')}
            </div>
            <div className="text-xl font-bold text-sky-950 mt-0.5 tabular-nums font-mono-num">
              {yearSummary.publicHolidays}
            </div>
          </div>
          <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-3">
            <div className="text-xs font-medium text-amber-800">
              {tx('Custom Holidays', 'প্রতিষ্ঠানের ছুটি')}
            </div>
            <div className="text-xl font-bold text-amber-950 mt-0.5 tabular-nums font-mono-num">
              {yearSummary.customHolidays}
            </div>
          </div>
        </div>
      </div>

      {/* Weekly Off-Days Configuration */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {tx('Weekly Off-Days (Weekends)', 'সাপ্তাহিক ছুটির দিন (Weekends)')}
            </h3>
            <p className="text-xs text-slate-500">
              {tx(
                'Select which days of the week the institute remains closed.',
                'সপ্তাহের কোন কোন দিন প্রতিষ্ঠান বন্ধ থাকবে তা নির্বাচন করুন।'
              )}
            </p>
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleApplyWeekendPreset([5, 6], tx('Fri & Sat', 'শুক্র ও শনি'))}
                className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
              >
                {tx('Fri & Sat', 'শুক্র ও শনি')}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleApplyWeekendPreset([5], tx('Friday Only', 'শুধু শুক্রবার'))}
                className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
              >
                {tx('Friday Only', 'শুধু শুক্রবার')}
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {weekdayList.map((day, idx) => {
            const isWeekend = calendarConfig.weekends.includes(idx);
            return (
              <button
                key={day}
                type="button"
                disabled={saving || !canEdit}
                onClick={() => void handleToggleWeekend(idx)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                  isWeekend
                    ? 'bg-[#2563eb] text-white border-[#2563eb]'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {isWeekend && <Check className="w-3.5 h-3.5" />}
                <span>{day}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split: Interactive Clickable Month Grid + Add/Edit & Holiday List */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Interactive Calendar Preview & Date Picker */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setViewMonth((m) => (m === 0 ? 11 : m - 1))}
                className="p-1.5 border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50"
                aria-label={tx('Previous month', 'আগের মাস')}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-sm font-bold text-slate-900 min-w-[110px] sm:min-w-[130px] text-center tabular-nums">
                {monthFullList[viewMonth]} {yearNum}
              </div>
              <button
                type="button"
                onClick={() => setViewMonth((m) => (m === 11 ? 0 : m + 1))}
                className="p-1.5 border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50"
                aria-label={tx('Next month', 'পরের মাস')}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-500">
                {tx('Click a date to set holiday', 'যেকোনো তারিখে ক্লিক করে ছুটি যোগ করুন')}
              </span>
              <button
                type="button"
                onClick={handleJumpToday}
                className="px-2.5 py-1 text-xs font-semibold text-[#2563eb] bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg"
              >
                {tx('Today', 'আজ')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-6 sm:grid-cols-12 gap-1 bg-slate-100 p-1 rounded-lg">
            {monthShortList.map((label, idx) => (
              <button
                key={label}
                type="button"
                onClick={() => setViewMonth(idx)}
                className={`py-1.5 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                  viewMonth === idx
                    ? 'bg-[#2563eb] text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200">
              {weekdayList.map((dayName) => (
                <div
                  key={dayName}
                  className="py-2 text-center text-[11px] font-semibold text-slate-600 border-r border-slate-200 last:border-r-0"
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
                      className="min-h-[52px] sm:min-h-[60px] bg-slate-50/50 border-r border-b border-slate-200 last:border-r-0"
                    />
                  );
                }

                const dateObj = new Date(yearNum, viewMonth, cell.day);
                const isToday = cell.iso === todayIso;
                const isSelected = cell.iso === selectedDate;
                const holiday = holidayMap.get(cell.iso);
                const isWeekend = weekendSet.has(dateObj.getDay());

                let cellBg = 'bg-emerald-50/40 hover:bg-emerald-50';
                let badgeText = tx('Work', 'কর্ম');
                let badgeClass = 'bg-emerald-100 text-emerald-800';

                if (holiday?.type === 'Public Holiday') {
                  cellBg = 'bg-sky-50/75 hover:bg-sky-100/70';
                  badgeText = holiday.title;
                  badgeClass = 'bg-sky-100 text-sky-900';
                } else if (holiday?.type === 'Custom Holiday') {
                  cellBg = 'bg-amber-50/80 hover:bg-amber-100/70';
                  badgeText = holiday.title;
                  badgeClass = 'bg-amber-100 text-amber-900';
                } else if (holiday?.type === 'Event') {
                  cellBg = 'bg-blue-50/80 hover:bg-blue-100/70';
                  badgeText = holiday.title;
                  badgeClass = 'bg-blue-100 text-blue-900';
                } else if (isWeekend) {
                  cellBg = 'bg-rose-50/60 hover:bg-rose-100/60';
                  badgeText = tx('Off', 'ছুটি');
                  badgeClass = 'bg-rose-100 text-rose-800';
                }

                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => handleSelectCalendarDate(cell.iso!)}
                    className={`min-h-[52px] sm:min-h-[60px] p-1 sm:p-1.5 border-r border-b border-slate-200 flex flex-col justify-between text-left transition-colors ${cellBg} ${
                      isSelected
                        ? 'ring-2 ring-inset ring-slate-900'
                        : isToday
                          ? 'ring-2 ring-inset ring-[#2563eb]'
                          : ''
                    }`}
                    title={`${cell.iso} · ${badgeText}`}
                  >
                    <div className="flex items-center justify-between w-full">
                      {isToday ? (
                        <span className="text-[8px] sm:text-[9px] font-bold text-[#2563eb]">
                          {tx('TODAY', 'আজ')}
                        </span>
                      ) : (
                        <span />
                      )}
                      <span className="text-[11px] sm:text-xs font-semibold tabular-nums font-mono-num text-slate-800">
                        {cell.day}
                      </span>
                    </div>
                    <div
                      className={`mt-1 px-0.5 sm:px-1 py-0.5 rounded text-[8px] sm:text-[9px] font-medium truncate text-center w-full ${badgeClass}`}
                    >
                      {badgeText}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Reference Legend Strip */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-200 border border-emerald-400" />
              <span>{tx('Working Day', 'কর্মদিবস')}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-200 border border-rose-400" />
              <span>{tx('Weekend', 'সাপ্তাহিক ছুটি')}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-sky-200 border border-sky-400" />
              <span>{tx('Public Holiday', 'সরকারি ছুটি')}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-200 border border-amber-400" />
              <span>{tx('Custom Holiday', 'প্রতিষ্ঠানের ছুটি')}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-blue-200 border border-blue-400" />
              <span>{tx('Event', 'ইভেন্ট')}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm border-2 border-slate-900" />
              <span>{tx('Selected Date', 'নির্বাচিত তারিখ')}</span>
            </span>
          </div>
        </div>

        {/* Right Side: Add / Edit Holiday Form + Registered Holiday List */}
        <div className="xl:col-span-5 space-y-5">
          {/* Holiday / Event Entry Form */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                {editingHolidayId
                  ? tx('Edit Holiday / Event', 'ছুটি বা ইভেন্ট পরিবর্তন করুন')
                  : tx('Add Holiday or Event', 'নতুন ছুটি বা ইভেন্ট যোগ করুন')}
              </h3>
              {!editingHolidayId && (
                <div className="inline-flex p-0.5 rounded-lg bg-slate-100 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setEntryMode('single')}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                      entryMode === 'single' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    {tx('Single Day', 'একক দিন')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEntryMode('range')}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                      entryMode === 'range' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    {tx('Date Range', 'একাধিক দিন')}
                  </button>
                </div>
              )}
            </div>

            <form onSubmit={handleSaveHoliday} className="space-y-3">
              <div className={`grid gap-3 ${entryMode === 'range' && !editingHolidayId ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    {entryMode === 'range' && !editingHolidayId
                      ? tx('From Date *', 'শুরুর তারিখ *')
                      : tx('Date *', 'তারিখ *')}
                  </label>
                  <input
                    type="date"
                    required
                    disabled={!canEdit}
                    value={holDate}
                    onChange={(e) => setHolDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                {entryMode === 'range' && !editingHolidayId && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      {tx('To Date *', 'শেষের তারিখ *')}
                    </label>
                    <input
                      type="date"
                      required
                      disabled={!canEdit}
                      value={holEndDate}
                      onChange={(e) => setHolEndDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono-num border border-slate-300 rounded-lg"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {tx('Holiday / Event Title *', 'ছুটি বা ইভেন্টের নাম *')}
                </label>
                <input
                  type="text"
                  required
                  disabled={!canEdit}
                  value={holTitle}
                  onChange={(e) => setHolTitle(e.target.value)}
                  placeholder={tx('e.g. Eid-ul-Fitr Vacation / Annual Sports', 'যেমন: ঈদুল ফিতর ছুটি / বার্ষিক ক্রীড়া')}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {tx('Category Type', 'ধরন')}
                </label>
                <select
                  disabled={!canEdit}
                  value={holType}
                  onChange={(e) => setHolType(e.target.value as CalendarHoliday['type'])}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Public Holiday">{tx('Public Holiday', 'সরকারি ছুটি')}</option>
                  <option value="Custom Holiday">{tx('Custom Holiday', 'প্রতিষ্ঠানের ছুটি')}</option>
                  <option value="Event">{tx('Event', 'অনুষ্ঠান / ইভেন্ট')}</option>
                </select>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={saving || !canEdit}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-4 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg transition-colors disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>
                    {editingHolidayId
                      ? tx('Update Entry', 'আপডেট করুন')
                      : tx('Save to Calendar', 'ক্যালেন্ডারে সেভ করুন')}
                  </span>
                </button>
                {editingHolidayId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingHolidayId(null);
                      setHolTitle('');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>{tx('Cancel', 'বাতিল')}</span>
                  </button>
                )}
              </div>
            </form>
          </div>

          {/* Holidays List & Filter */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  {tx(`Holidays & Events (${yearHolidays.length})`, `ছুটি ও ইভেন্ট তালিকা (${yearHolidays.length})`)}
                </h3>
                <span className="text-xs font-mono-num text-slate-500">{selectedYear}</span>
              </div>
              <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
                <div className="relative w-full sm:flex-1 sm:min-w-[140px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
                  <input
                    type="text"
                    value={filterQuery}
                    onChange={(e) => setFilterQuery(e.target.value)}
                    placeholder={tx('Search title or date...', 'নাম বা তারিখ খুঁজুন...')}
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <select
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value as 'ALL' | CalendarHoliday['type'])}
                  className="w-full sm:w-auto px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="ALL">{tx('All Types', 'সব ধরন')}</option>
                  <option value="Public Holiday">{tx('Public Holiday', 'সরকারি ছুটি')}</option>
                  <option value="Custom Holiday">{tx('Custom Holiday', 'প্রতিষ্ঠানের ছুটি')}</option>
                  <option value="Event">{tx('Event', 'ইভেন্ট')}</option>
                </select>
              </div>
            </div>

            {yearHolidays.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500">
                {tx(
                  `No holidays or events recorded for ${selectedYear}.`,
                  `${selectedYear} সালের জন্য কোনো ছুটি বা ইভেন্ট যুক্ত করা হয়নি।`
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-200 max-h-[340px] overflow-y-auto">
                {yearHolidays.map((h) => (
                  <div
                    key={h.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">{h.title}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        <span className="font-mono-num font-semibold text-slate-700">{h.date}</span>
                        <span className="mx-1.5">·</span>
                        <span>{translateHolidayType(h.type)}</span>
                      </div>
                    </div>
                    {canEdit && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleSelectCalendarDate(h.date)}
                          className="p-1.5 text-slate-500 hover:text-[#2563eb] hover:bg-blue-50 rounded"
                          aria-label={tx('Edit holiday', 'পরিবর্তন করুন')}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteHoliday(h.id)}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded"
                          aria-label={tx('Delete holiday', 'মুছে ফেলুন')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
