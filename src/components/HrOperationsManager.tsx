import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  Plus,
  Printer,
  Save,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { getAccountLedger, saveAccountLedgerVouchers } from '../services/financeService';
import {
  getPayrollSheet,
  getStaffAttendanceSheet,
  getStaffLeaveRecord,
  savePayrollSheet,
  saveStaffAttendanceSheet,
  saveStaffLeaveRecord,
} from '../services/hrService';
import type {
  AcademicMasterPayload,
  AccountVoucherRecord,
  AttendanceStatus,
  Institute,
  LeaveTypeItem,
  PayrollEntry,
  StaffCategory,
  StaffLeaveApplication,
  StaffMemberRecord,
} from '../types/portal';

interface HrOperationsManagerProps {
  mode: 'hr-att' | 'hr-payroll';
  institute: Institute;
  currentUid: string;
  canEdit: boolean;
  masterConfig: AcademicMasterPayload;
  staff: StaffMemberRecord[];
  initialAttSubTab?: 'daily' | 'leave-apps' | 'leave-types';
  onGoStaffDirectory: () => void;
}

function getTodayStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function getCurrentMonthStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export const HrOperationsManager: React.FC<HrOperationsManagerProps> = ({
  mode,
  institute,
  currentUid,
  canEdit,
  masterConfig,
  staff,
  initialAttSubTab,
  onGoStaffDirectory,
}) => {
  const defaultYear = masterConfig.activeYear || masterConfig.academicYears[0] || '2026';

  // Staff Attendance & Leave tabs
  const [attSubTab, setAttSubTab] = useState<'daily' | 'leave-apps' | 'leave-types'>(
    initialAttSubTab || 'daily'
  );

  useEffect(() => {
    if (initialAttSubTab) setAttSubTab(initialAttSubTab);
  }, [initialAttSubTab]);
  const [attDate, setAttDate] = useState<string>(getTodayStr);
  const [attCategoryFilter, setAttCategoryFilter] = useState<'ALL' | StaffCategory>('ALL');
  const [records, setRecords] = useState<Record<string, AttendanceStatus>>({});
  const [approvedLeaveIds, setApprovedLeaveIds] = useState<Set<string>>(new Set());
  const [sheetExists, setSheetExists] = useState(false);
  const [loadingAtt, setLoadingAtt] = useState(false);

  // Staff Leave state
  const [leaveYear, setLeaveYear] = useState(defaultYear);
  const [leaveTypes, setLeaveTypes] = useState<LeaveTypeItem[]>([]);
  const [applications, setApplications] = useState<StaffLeaveApplication[]>([]);
  const [leaveStaffId, setLeaveStaffId] = useState('');
  const [leaveTypeName, setLeaveTypeName] = useState('');
  const [leaveFromDate, setLeaveFromDate] = useState(getTodayStr);
  const [leaveToDate, setLeaveToDate] = useState(getTodayStr);
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveInitialStatus, setLeaveInitialStatus] = useState<'approved' | 'pending'>('approved');
  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeMaxDays, setNewTypeMaxDays] = useState('14');

  // Payroll state
  const [payMonth, setPayMonth] = useState<string>(getCurrentMonthStr);
  const [entries, setEntries] = useState<PayrollEntry[]>([]);
  const [payrollSavedOnce, setPayrollSavedOnce] = useState(false);
  const [loadingPayroll, setLoadingPayroll] = useState(false);
  const [payslipEntry, setPayslipEntry] = useState<PayrollEntry | null>(null);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const activeStaff = useMemo(
    () => staff.filter((s) => s.status === 'active').sort((a, b) => a.employeeCode.localeCompare(b.employeeCode)),
    [staff]
  );

  const visibleStaffForAtt = useMemo(() => {
    if (attCategoryFilter === 'ALL') return activeStaff;
    return activeStaff.filter((s) => s.roleCategory === attCategoryFilter);
  }, [activeStaff, attCategoryFilter]);

  // Load Staff Attendance & Approved Leaves
  useEffect(() => {
    if (mode !== 'hr-att') return;
    let cancelled = false;
    async function load() {
      setLoadingAtt(true);
      setFeedback(null);
      try {
        const yearForDate = attDate.slice(0, 4) || leaveYear;
        const [sheet, leaveDoc] = await Promise.all([
          getStaffAttendanceSheet(institute.id, attDate),
          getStaffLeaveRecord(institute.id, yearForDate),
        ]);
        if (cancelled) return;

        setLeaveTypes(leaveDoc.leaveTypes);
        setApplications(leaveDoc.applications);
        if (leaveDoc.leaveTypes.length > 0 && !leaveTypeName) {
          setLeaveTypeName(leaveDoc.leaveTypes[0].name);
        }

        const onLeave = new Set<string>();
        for (const app of leaveDoc.applications) {
          if (app.status === 'approved' && app.fromDate <= attDate && attDate <= app.toDate) {
            onLeave.add(app.staffId);
          }
        }
        setApprovedLeaveIds(onLeave);

        const nextRecs: Record<string, AttendanceStatus> = {};
        setSheetExists(Boolean(sheet));
        for (const member of activeStaff) {
          nextRecs[member.id] = sheet?.records?.[member.id] || (onLeave.has(member.id) ? 'leave' : 'present');
        }
        setRecords(nextRecs);
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Unable to load staff attendance data.',
          });
        }
      } finally {
        if (!cancelled) setLoadingAtt(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [mode, institute.id, attDate, leaveYear, activeStaff, leaveTypeName]);

  // Reload Leave Record if user changes leaveYear in Leave Sub-tab
  useEffect(() => {
    if (mode !== 'hr-att' || attSubTab === 'daily') return;
    let cancelled = false;
    getStaffLeaveRecord(institute.id, leaveYear)
      .then((docData) => {
        if (!cancelled) {
          setLeaveTypes(docData.leaveTypes);
          setApplications(docData.applications);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [mode, attSubTab, institute.id, leaveYear]);

  // Load Payroll Sheet for selected month
  useEffect(() => {
    if (mode !== 'hr-payroll') return;
    let cancelled = false;
    async function loadPay() {
      setLoadingPayroll(true);
      setFeedback(null);
      try {
        const sheet = await getPayrollSheet(institute.id, payMonth);
        if (cancelled) return;
        if (sheet) {
          setPayrollSavedOnce(true);
          setEntries(sheet.entries);
        } else {
          setPayrollSavedOnce(false);
          const generated: PayrollEntry[] = activeStaff.map((s) => ({
            staffId: s.id,
            employeeCode: s.employeeCode,
            name: s.name,
            designation: s.designation,
            roleCategory: s.roleCategory,
            basicSalary: s.basicSalary,
            allowances: s.allowances,
            bonus: 0,
            deductions: 0,
            netPay: s.basicSalary + s.allowances,
            status: 'pending',
            paidDate: '',
            paymentMethod: 'Cash',
            note: '',
          }));
          setEntries(generated);
        }
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Unable to load payroll sheet.',
          });
        }
      } finally {
        if (!cancelled) setLoadingPayroll(false);
      }
    }
    void loadPay();
    return () => {
      cancelled = true;
    };
  }, [mode, institute.id, payMonth, activeStaff]);

  const attCounts = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    let leave = 0;
    for (const s of visibleStaffForAtt) {
      const st = records[s.id] || 'present';
      if (st === 'present') present += 1;
      else if (st === 'absent') absent += 1;
      else if (st === 'late') late += 1;
      else leave += 1;
    }
    const total = visibleStaffForAtt.length;
    const rate = total > 0 ? Math.round(((present + late) / total) * 100) : 0;
    return { present, absent, late, leave, total, rate };
  }, [visibleStaffForAtt, records]);

  const markAllAtt = (status: AttendanceStatus) => {
    const next = { ...records };
    for (const s of visibleStaffForAtt) {
      next[s.id] = approvedLeaveIds.has(s.id) && status === 'present' ? 'leave' : status;
    }
    setRecords(next);
  };

  const handleSaveStaffAttendance = async () => {
    if (!canEdit || activeStaff.length === 0) return;
    setSaving(true);
    setFeedback(null);
    try {
      const payload: Record<string, AttendanceStatus> = {};
      for (const s of activeStaff) {
        payload[s.id] = records[s.id] || 'present';
      }
      await saveStaffAttendanceSheet(institute.id, currentUid, attDate, payload);
      setSheetExists(true);
      setFeedback({ type: 'success', text: `Staff attendance saved for ${attDate}.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save staff attendance.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitStaffLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const member = activeStaff.find((s) => s.id === leaveStaffId);
    if (!member) {
      setFeedback({ type: 'error', text: 'Select a staff member first.' });
      return;
    }
    if (leaveToDate < leaveFromDate) {
      setFeedback({ type: 'error', text: 'To Date must be on or after From Date.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const app: StaffLeaveApplication = {
        id: `slv_${Date.now()}`,
        staffId: member.id,
        staffName: member.name,
        employeeCode: member.employeeCode,
        designation: member.designation,
        leaveType: leaveTypeName || leaveTypes[0]?.name || 'Casual Leave (CL)',
        fromDate: leaveFromDate,
        toDate: leaveToDate,
        reason: leaveReason.trim() || 'Staff leave',
        status: leaveInitialStatus,
      };
      const nextApps = [app, ...applications];
      await saveStaffLeaveRecord(institute.id, leaveYear, currentUid, leaveTypes, nextApps);
      setApplications(nextApps);
      setLeaveReason('');
      setFeedback({ type: 'success', text: `Staff leave recorded for ${member.name}.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save staff leave application.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateLeaveStatus = async (
    id: string,
    status: 'approved' | 'pending' | 'rejected'
  ) => {
    if (!canEdit) return;
    setSaving(true);
    setFeedback(null);
    try {
      const nextApps = applications.map((a) => (a.id === id ? { ...a, status } : a));
      await saveStaffLeaveRecord(institute.id, leaveYear, currentUid, leaveTypes, nextApps);
      setApplications(nextApps);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update leave status.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLeaveApp = async (id: string) => {
    if (!canEdit) return;
    setSaving(true);
    setFeedback(null);
    try {
      const nextApps = applications.filter((a) => a.id !== id);
      await saveStaffLeaveRecord(institute.id, leaveYear, currentUid, leaveTypes, nextApps);
      setApplications(nextApps);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete leave entry.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAddLeaveType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !newTypeName.trim()) return;
    setSaving(true);
    setFeedback(null);
    try {
      const nextTypes: LeaveTypeItem[] = [
        ...leaveTypes,
        { id: `slt_${Date.now()}`, name: newTypeName.trim(), maxDays: Math.max(1, Number(newTypeMaxDays) || 10) },
      ];
      await saveStaffLeaveRecord(institute.id, leaveYear, currentUid, nextTypes, applications);
      setLeaveTypes(nextTypes);
      setNewTypeName('');
      setFeedback({ type: 'success', text: 'Staff leave category added.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to add leave type.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLeaveType = async (id: string) => {
    if (!canEdit || leaveTypes.length <= 1) return;
    setSaving(true);
    setFeedback(null);
    try {
      const nextTypes = leaveTypes.filter((t) => t.id !== id);
      await saveStaffLeaveRecord(institute.id, leaveYear, currentUid, nextTypes, applications);
      setLeaveTypes(nextTypes);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to remove leave category.',
      });
    } finally {
      setSaving(false);
    }
  };

  // Payroll helpers
  const updatePayrollEntry = (staffId: string, patch: Partial<PayrollEntry>) => {
    setEntries((prev) =>
      prev.map((e) => {
        if (e.staffId !== staffId) return e;
        const merged = { ...e, ...patch };
        merged.netPay = Math.max(
          0,
          Math.round(merged.basicSalary + merged.allowances + merged.bonus - merged.deductions)
        );
        if (patch.status === 'paid' && !merged.paidDate) {
          merged.paidDate = getTodayStr();
        }
        return merged;
      })
    );
  };

  const syncNewStaffIntoPayroll = () => {
    const mapById = new Map(entries.map((e) => [e.staffId, e]));
    const next: PayrollEntry[] = activeStaff.map((s) => {
      const existing = mapById.get(s.id);
      if (existing) {
        return {
          ...existing,
          name: s.name,
          designation: s.designation,
          roleCategory: s.roleCategory,
          basicSalary: s.basicSalary,
          allowances: s.allowances,
          netPay: Math.max(0, Math.round(s.basicSalary + s.allowances + existing.bonus - existing.deductions)),
        };
      }
      return {
        staffId: s.id,
        employeeCode: s.employeeCode,
        name: s.name,
        designation: s.designation,
        roleCategory: s.roleCategory,
        basicSalary: s.basicSalary,
        allowances: s.allowances,
        bonus: 0,
        deductions: 0,
        netPay: s.basicSalary + s.allowances,
        status: 'pending',
        paidDate: '',
        paymentMethod: 'Cash',
        note: '',
      };
    });
    setEntries(next);
    setFeedback({ type: 'success', text: 'Synced latest active staff salary structure into this sheet.' });
  };

  const markAllPaid = () => {
    const today = getTodayStr();
    setEntries((prev) =>
      prev.map((e) => ({
        ...e,
        status: 'paid',
        paidDate: e.paidDate || today,
      }))
    );
  };

  const staffById = useMemo(() => {
    const map = new Map<string, StaffMemberRecord>();
    for (const s of staff) map.set(s.id, s);
    return map;
  }, [staff]);

  const handleSavePayroll = async () => {
    if (!canEdit || entries.length === 0) return;
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await savePayrollSheet(institute.id, currentUid, payMonth, entries);
      setEntries(saved.entries);
      setPayrollSavedOnce(true);

      // Non-fatal General Accounts auto-posting: sync paid salaries as Expense vouchers and remove reverted pending entries
      try {
        const accLedger = await getAccountLedger(institute.id, payMonth);
        const prefix = `auto_pay_${payMonth}_`;
        const nonPayrollVouchers = accLedger.vouchers.filter((v) => !v.id.startsWith(prefix));
        const payrollVouchers: AccountVoucherRecord[] = saved.entries
          .filter((e) => e.status === 'paid' && e.netPay > 0)
          .map((e) => ({
            id: `${prefix}${e.staffId}`,
            voucherNo: `SAL-${payMonth.replace('-', '')}-${e.employeeCode}`,
            date: e.paidDate || getTodayStr(),
            voucherType: 'Expense',
            subType: 'Payment',
            accountHeadId: 'auto_staff_payroll',
            accountHeadName: 'Staff Salary & Payroll',
            paymentMode: e.paymentMethod,
            toMode: '',
            amount: e.netPay,
            description: `${e.name} (${e.employeeCode}) · ${e.designation} · ${payMonth}`,
            reference: `${e.employeeCode}/${payMonth}`,
            createdByUid: currentUid,
          }));

        if (
          payrollVouchers.length > 0 ||
          accLedger.vouchers.some((v) => v.id.startsWith(prefix))
        ) {
          await saveAccountLedgerVouchers(institute.id, currentUid, payMonth, [
            ...payrollVouchers,
            ...nonPayrollVouchers,
          ]);
        }
      } catch {
        // Non-blocking if user lacks General Accounts permission
      }

      setFeedback({ type: 'success', text: `Payroll sheet saved for ${payMonth}.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save payroll sheet.',
      });
    } finally {
      setSaving(false);
    }
  };

  const payrollTotals = useMemo(() => {
    let gross = 0;
    let deductions = 0;
    let net = 0;
    let paid = 0;
    let paidCount = 0;
    for (const e of entries) {
      gross += e.basicSalary + e.allowances + e.bonus;
      deductions += e.deductions;
      net += e.netPay;
      if (e.status === 'paid') {
        paid += e.netPay;
        paidCount += 1;
      }
    }
    return { gross, deductions, net, paid, pending: Math.max(0, net - paid), paidCount };
  }, [entries]);

  const exportPayrollCsv = () => {
    const headers = [
      'Employee ID',
      'Name',
      'Designation',
      'Basic',
      'Allowances',
      'Bonus',
      'Deductions',
      'Net Pay',
      'Method',
      'Status',
      'Paid Date',
    ];
    const rows = entries.map((e) =>
      [
        e.employeeCode,
        e.name,
        e.designation,
        String(e.basicSalary),
        String(e.allowances),
        String(e.bonus),
        String(e.deductions),
        String(e.netPay),
        e.paymentMethod,
        e.status,
        e.paidDate || '',
      ]
        .map((v) => `"${v.replace(/"/g, '""')}"`)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${institute.code}_payroll_${payMonth}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (mode === 'hr-att') {
    return (
      <div className="space-y-5">
        {feedback && (
          <div
            className={`ip-anim-toast px-4 py-3 rounded-xl border text-xs flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-bold text-slate-900">Staff Attendance &amp; Leave</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Mark daily faculty attendance and approve staff leave applications.
            </p>
          </div>
          <div className="inline-flex flex-wrap max-w-full rounded-lg border border-slate-200 p-0.5 bg-slate-50 self-start">
            <button
              type="button"
              onClick={() => setAttSubTab('daily')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                attSubTab === 'daily'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Daily Attendance
            </button>
            <button
              type="button"
              onClick={() => setAttSubTab('leave-apps')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                attSubTab === 'leave-apps'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Leave Applications ({applications.length})
            </button>
            <button
              type="button"
              onClick={() => setAttSubTab('leave-types')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                attSubTab === 'leave-types'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Leave Types
            </button>
          </div>
        </div>

        {attSubTab === 'daily' ? (
          <>
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Date</label>
                  <input
                    type="date"
                    value={attDate}
                    onChange={(e) => setAttDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Category Filter
                  </label>
                  <select
                    value={attCategoryFilter}
                    onChange={(e) => setAttCategoryFilter(e.target.value as 'ALL' | StaffCategory)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="ALL">All Active Staff</option>
                    <option value="Teacher">Teachers Only</option>
                    <option value="Admin Staff">Admin Staff</option>
                    <option value="Accountant">Accountants</option>
                    <option value="Support Staff">Support Staff</option>
                  </select>
                </div>
                <div className="flex items-end gap-2 flex-wrap">
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        onClick={() => markAllAtt('present')}
                        disabled={visibleStaffForAtt.length === 0}
                        className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-50"
                      >
                        Mark All Present
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveStaffAttendance}
                        disabled={saving || loadingAtt || activeStaff.length === 0}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{saving ? 'Saving...' : 'Save Attendance'}</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print</span>
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-4 text-xs">
                <span className="text-slate-500">
                  Total: <strong className="text-slate-900 tabular-nums">{attCounts.total}</strong>
                </span>
                <span className="text-emerald-700">
                  Present: <strong className="tabular-nums">{attCounts.present}</strong>
                </span>
                <span className="text-rose-700">
                  Absent: <strong className="tabular-nums">{attCounts.absent}</strong>
                </span>
                <span className="text-amber-700">
                  Late: <strong className="tabular-nums">{attCounts.late}</strong>
                </span>
                <span className="text-indigo-700">
                  Leave: <strong className="tabular-nums">{attCounts.leave}</strong>
                </span>
                <span className="text-slate-700">
                  Rate: <strong className="font-mono-num">{attCounts.rate}%</strong>
                </span>
                <span className="text-[11px] text-slate-500">
                  {sheetExists ? 'Saved sheet loaded' : 'New draft sheet'}
                </span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {loadingAtt ? (
                <div className="p-8 text-center text-xs text-slate-500">Loading staff sheet...</div>
              ) : visibleStaffForAtt.length === 0 ? (
                <div className="p-8 text-center space-y-3">
                  <Users className="w-7 h-7 text-slate-400 mx-auto" />
                  <div className="text-sm font-semibold text-slate-800">No active staff available</div>
                  <button
                    type="button"
                    onClick={onGoStaffDirectory}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Enroll Staff &amp; Teachers</span>
                  </button>
                </div>
              ) : (
                <>
                  <div className="md:hidden divide-y divide-slate-200">
                    {visibleStaffForAtt.map((member) => {
                      const st = records[member.id] || 'present';
                      const onLeave = approvedLeaveIds.has(member.id);
                      return (
                        <div key={member.id} className="p-3.5 space-y-2.5 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-semibold text-slate-900">{member.name}</div>
                              <div className="text-[11px] text-slate-500">
                                <span className="font-mono-num">{member.employeeCode}</span> · {member.designation} · {member.department}
                              </div>
                            </div>
                            {onLeave && (
                              <span className="text-[10px] px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold shrink-0">
                                Approved Leave
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-4 gap-1.5">
                            {(
                              [
                                { key: 'present', label: 'Present', activeCls: 'bg-emerald-600 text-white border-emerald-600' },
                                { key: 'absent', label: 'Absent', activeCls: 'bg-rose-600 text-white border-rose-600' },
                                { key: 'late', label: 'Late', activeCls: 'bg-amber-500 text-white border-amber-500' },
                                { key: 'leave', label: 'Leave', activeCls: 'bg-indigo-600 text-white border-indigo-600' },
                              ] as const
                            ).map((btn) => (
                              <button
                                key={btn.key}
                                type="button"
                                disabled={!canEdit}
                                onClick={() => setRecords((prev) => ({ ...prev, [member.id]: btn.key }))}
                                className={`min-h-[38px] px-2 py-1.5 text-[11px] font-semibold rounded-lg border transition-colors ${
                                  st === btn.key
                                    ? btn.activeCls
                                    : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                                } ${!canEdit ? 'opacity-75 cursor-default' : ''}`}
                              >
                                {btn.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                          <th className="py-2.5 px-4">Emp ID</th>
                          <th className="py-2.5 px-4">Staff Name</th>
                          <th className="py-2.5 px-4">Designation · Dept</th>
                          <th className="py-2.5 px-4 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {visibleStaffForAtt.map((member) => {
                          const st = records[member.id] || 'present';
                          const onLeave = approvedLeaveIds.has(member.id);
                          return (
                            <tr key={member.id} className="hover:bg-slate-50/60">
                              <td className="py-2.5 px-4 font-mono-num text-slate-600">
                                {member.employeeCode}
                              </td>
                              <td className="py-2.5 px-4">
                                <div className="font-semibold text-slate-900">{member.name}</div>
                                {onLeave && (
                                  <div className="text-[11px] text-indigo-700 font-medium">
                                    Approved Leave on {attDate}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-slate-700">
                                {member.designation} · {member.department}
                              </td>
                              <td className="py-2.5 px-4 text-right">
                                <div className="inline-flex items-center gap-1">
                                  {(
                                    [
                                      { key: 'present', label: 'Present', activeCls: 'bg-emerald-600 text-white border-emerald-600' },
                                      { key: 'absent', label: 'Absent', activeCls: 'bg-rose-600 text-white border-rose-600' },
                                      { key: 'late', label: 'Late', activeCls: 'bg-amber-500 text-white border-amber-500' },
                                      { key: 'leave', label: 'Leave', activeCls: 'bg-indigo-600 text-white border-indigo-600' },
                                    ] as const
                                  ).map((btn) => (
                                    <button
                                      key={btn.key}
                                      type="button"
                                      disabled={!canEdit}
                                      onClick={() => setRecords((prev) => ({ ...prev, [member.id]: btn.key }))}
                                      className={`px-2.5 py-1 text-[11px] font-semibold rounded border transition-colors ${
                                        st === btn.key
                                          ? btn.activeCls
                                          : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                                      } ${!canEdit ? 'opacity-75 cursor-default' : ''}`}
                                    >
                                      {btn.label}
                                    </button>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </>
        ) : attSubTab === 'leave-apps' ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <form
              onSubmit={handleSubmitStaffLeave}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5 h-fit"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900">New Staff Leave</span>
                <select
                  value={leaveYear}
                  onChange={(e) => setLeaveYear(e.target.value)}
                  className="px-2 py-1 text-xs border border-slate-300 rounded bg-white font-mono-num"
                >
                  {masterConfig.academicYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Teacher / Staff Member
                </label>
                <select
                  value={leaveStaffId}
                  onChange={(e) => setLeaveStaffId(e.target.value)}
                  required
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Select staff...</option>
                  {activeStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.designation})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Type</label>
                  <select
                    value={leaveTypeName}
                    onChange={(e) => setLeaveTypeName(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {leaveTypes.map((lt) => (
                      <option key={lt.id} value={lt.name}>
                        {lt.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Status</label>
                  <select
                    value={leaveInitialStatus}
                    onChange={(e) => setLeaveInitialStatus(e.target.value as 'approved' | 'pending')}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="approved">Approved</option>
                    <option value="pending">Pending</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">From</label>
                  <input
                    type="date"
                    value={leaveFromDate}
                    onChange={(e) => setLeaveFromDate(e.target.value)}
                    required
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">To</label>
                  <input
                    type="date"
                    value={leaveToDate}
                    onChange={(e) => setLeaveToDate(e.target.value)}
                    required
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Reason</label>
                <textarea
                  rows={2}
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={!canEdit || saving || activeStaff.length === 0}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Submit Staff Leave</span>
              </button>
            </form>

            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2 text-xs font-bold text-slate-900">
                <CalendarCheck className="w-4 h-4 text-[#2563eb]" />
                <span>Staff Leave Applications ({applications.length})</span>
              </div>
              {applications.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No staff leave applications for Year {leaveYear}.
                </div>
              ) : (
                <>
                  <div className="md:hidden divide-y divide-slate-200">
                    {applications.map((app) => (
                      <div key={app.id} className="p-3.5 space-y-2 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-semibold text-slate-900">{app.staffName}</div>
                            <div className="text-[11px] text-slate-500">
                              <span className="font-mono-num">{app.employeeCode}</span> · {app.designation}
                            </div>
                          </div>
                          <span
                            className={`capitalize font-semibold text-[11px] shrink-0 ${
                              app.status === 'approved'
                                ? 'text-emerald-700'
                                : app.status === 'rejected'
                                  ? 'text-rose-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            {app.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600">
                          <span className="font-medium text-slate-800">{app.leaveType}</span> ·{' '}
                          <span className="font-mono-num">{app.fromDate} → {app.toDate}</span>
                        </div>
                        {canEdit && (
                          <div className="flex items-center justify-end gap-3 pt-1">
                            {app.status !== 'approved' && (
                              <button
                                type="button"
                                onClick={() => handleUpdateLeaveStatus(app.id, 'approved')}
                                className="px-2.5 py-1 rounded bg-emerald-50 text-emerald-700 font-semibold"
                              >
                                Approve
                              </button>
                            )}
                            {app.status !== 'rejected' && (
                              <button
                                type="button"
                                onClick={() => handleUpdateLeaveStatus(app.id, 'rejected')}
                                className="px-2.5 py-1 rounded bg-amber-50 text-amber-700 font-semibold"
                              >
                                Reject
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteLeaveApp(app.id)}
                              className="p-1.5 text-rose-600 hover:text-rose-800"
                              aria-label="Delete leave"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                          <th className="py-2.5 px-4">Staff Member</th>
                          <th className="py-2.5 px-4">Type &amp; Dates</th>
                          <th className="py-2.5 px-4">Status</th>
                          {canEdit && <th className="py-2.5 px-4 text-right">Actions</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {applications.map((app) => (
                          <tr key={app.id}>
                            <td className="py-2.5 px-4">
                              <div className="font-semibold text-slate-900">{app.staffName}</div>
                              <div className="text-[11px] text-slate-500">
                                {app.employeeCode} · {app.designation}
                              </div>
                            </td>
                            <td className="py-2.5 px-4">
                              <div className="font-medium text-slate-800">{app.leaveType}</div>
                              <div className="text-[11px] font-mono-num text-slate-500">
                                {app.fromDate} → {app.toDate}
                              </div>
                            </td>
                            <td className="py-2.5 px-4 capitalize font-semibold">
                              <span
                                className={
                                  app.status === 'approved'
                                    ? 'text-emerald-700'
                                    : app.status === 'rejected'
                                      ? 'text-rose-700'
                                      : 'text-amber-700'
                                }
                              >
                                {app.status}
                              </span>
                            </td>
                            {canEdit && (
                              <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                                {app.status !== 'approved' && (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateLeaveStatus(app.id, 'approved')}
                                    className="text-emerald-700 hover:underline font-semibold"
                                  >
                                    Approve
                                  </button>
                                )}
                                {app.status !== 'rejected' && (
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateLeaveStatus(app.id, 'rejected')}
                                    className="text-amber-700 hover:underline font-semibold"
                                  >
                                    Reject
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteLeaveApp(app.id)}
                                  className="text-rose-600 hover:text-rose-800 inline-flex items-center align-middle"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <form
              onSubmit={handleAddLeaveType}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5 h-fit"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <ClipboardList className="w-4 h-4 text-[#2563eb]" />
                <span>Add Staff Leave Type</span>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Name</label>
                <input
                  type="text"
                  required
                  value={newTypeName}
                  onChange={(e) => setNewTypeName(e.target.value)}
                  placeholder="e.g., Maternity Leave, Study Leave"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Max Allowed Days / Year
                </label>
                <input
                  type="text" inputMode="decimal" data-en-num="dec" lang="en"
                  min={1}
                  max={365}
                  value={newTypeMaxDays}
                  onChange={(e) => setNewTypeMaxDays(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <button
                type="submit"
                disabled={!canEdit || saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Category</span>
              </button>
            </form>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 text-xs font-bold text-slate-900">
                Configured Leave Types ({leaveTypes.length})
              </div>
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2.5 px-4">Type</th>
                    <th className="py-2.5 px-4 text-right">Max Days</th>
                    {canEdit && <th className="py-2.5 px-4 text-right">Remove</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {leaveTypes.map((lt) => (
                    <tr key={lt.id}>
                      <td className="py-2.5 px-4 font-semibold text-slate-900">{lt.name}</td>
                      <td className="py-2.5 px-4 text-right font-mono-num text-slate-700">{lt.maxDays}</td>
                      {canEdit && (
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteLeaveType(lt.id)}
                            className="text-rose-600 hover:text-rose-800 inline-flex items-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  }

  // hr-payroll mode
  return (
    <div className="space-y-5">
      <div className={payslipEntry ? 'print:hidden space-y-5' : 'space-y-5'}>
      {feedback && (
        <div
          className={`ip-anim-toast px-4 py-3 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Net Payroll</div>
          <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            ৳{payrollTotals.net.toLocaleString('en-US')}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {entries.length} staff entries
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Disbursed (Paid)</div>
          <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
            ৳{payrollTotals.paid.toLocaleString('en-US')}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {payrollTotals.paidCount} / {entries.length} paid
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Remaining Payable</div>
          <div className="text-2xl font-bold text-amber-700 mt-1 tabular-nums">
            ৳{payrollTotals.pending.toLocaleString('en-US')}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Pending salary payout</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Deductions Applied</div>
          <div className="text-2xl font-bold text-rose-700 mt-1 tabular-nums">
            ৳{payrollTotals.deductions.toLocaleString('en-US')}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {payrollSavedOnce ? 'Saved sheet' : 'Unsaved draft'}
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h1 className="text-base font-bold text-slate-900">Monthly Salary &amp; Payroll</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Adjust bonuses or deductions, mark salary disbursements, and print employee payslips.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={payMonth}
            onChange={(e) => setPayMonth(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono-num"
          />
          {canEdit && (
            <>
              <button
                type="button"
                onClick={syncNewStaffIntoPayroll}
                disabled={activeStaff.length === 0}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-50"
              >
                Sync Staff List
              </button>
              <button
                type="button"
                onClick={markAllPaid}
                disabled={entries.length === 0}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-50"
              >
                Mark All Paid
              </button>
            </>
          )}
          <button
            type="button"
            onClick={exportPayrollCsv}
            disabled={entries.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={handleSavePayroll}
              disabled={saving || loadingPayroll || entries.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Payroll'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loadingPayroll ? (
          <div className="p-8 text-center text-xs text-slate-500">Loading monthly payroll sheet...</div>
        ) : entries.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <Banknote className="w-7 h-7 text-slate-400 mx-auto" />
            <div className="text-sm font-semibold text-slate-800">No active staff to generate payroll</div>
            <button
              type="button"
              onClick={onGoStaffDirectory}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Go to Staff Directory</span>
            </button>
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-200">
              {entries.map((e) => {
                const staffMeta = staffById.get(e.staffId);
                return (
                  <div key={e.staffId} className="p-3.5 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900">{e.name}</div>
                        <div className="text-[11px] text-slate-500">
                          <span className="font-mono-num">{e.employeeCode}</span> · {e.designation}
                        </div>
                        {(staffMeta?.bankAccountNo || staffMeta?.mobileBankingNo) && (
                          <div className="text-[10px] text-slate-500 font-mono-num mt-0.5 break-all">
                            {staffMeta.bankAccountNo
                              ? `${staffMeta.bankName || 'Bank'}: ${staffMeta.bankAccountNo}`
                              : ''}
                            {staffMeta.bankAccountNo && staffMeta.mobileBankingNo ? ' · ' : ''}
                            {staffMeta.mobileBankingNo ? `MFS: ${staffMeta.mobileBankingNo}` : ''}
                          </div>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[10px] text-slate-500">Net Pay</div>
                        <div className="font-mono-num font-bold text-sm text-slate-900">
                          ৳{e.netPay.toLocaleString('en-US')}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <div className="text-[10px] text-slate-500 mb-0.5">Basic+Allow</div>
                        <div className="py-1.5 px-2 rounded bg-slate-50 border border-slate-200 font-mono-num text-slate-700">
                          ৳{(e.basicSalary + e.allowances).toLocaleString('en-US')}
                        </div>
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">Bonus (৳)</label>
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={0}
                          disabled={!canEdit}
                          value={e.bonus}
                          onChange={(ev) =>
                            updatePayrollEntry(e.staffId, { bonus: Math.max(0, Number(ev.target.value) || 0) })
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded font-mono-num bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">Deduct (৳)</label>
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={0}
                          disabled={!canEdit}
                          value={e.deductions}
                          onChange={(ev) =>
                            updatePayrollEntry(e.staffId, {
                              deductions: Math.max(0, Number(ev.target.value) || 0),
                            })
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded font-mono-num bg-white"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <select
                        disabled={!canEdit}
                        value={e.paymentMethod}
                        onChange={(ev) =>
                          updatePayrollEntry(e.staffId, {
                            paymentMethod: ev.target.value as 'Cash' | 'Bank' | 'Mobile Banking',
                          })
                        }
                        className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs"
                      >
                        <option value="Cash">Cash</option>
                        <option value="Bank">Bank</option>
                        <option value="Mobile Banking">Mobile Banking</option>
                      </select>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() =>
                            updatePayrollEntry(e.staffId, {
                              status: e.status === 'paid' ? 'pending' : 'paid',
                            })
                          }
                          className={`min-h-[34px] px-3 py-1 text-[11px] font-semibold rounded-lg border ${
                            e.status === 'paid'
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white text-amber-700 border-amber-300 hover:bg-amber-50'
                          }`}
                        >
                          {e.status === 'paid' ? 'Paid' : 'Pending'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPayslipEntry(e)}
                          className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 text-[#2563eb] font-semibold"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>Slip</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2.5 px-3">Staff</th>
                    <th className="py-2.5 px-3 text-right">Basic + Allow.</th>
                    <th className="py-2.5 px-3 text-right w-24">Bonus (৳)</th>
                    <th className="py-2.5 px-3 text-right w-24">Deduct (৳)</th>
                    <th className="py-2.5 px-3 text-right">Net Pay</th>
                    <th className="py-2.5 px-3">Method</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Payslip</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {entries.map((e) => {
                    const staffMeta = staffById.get(e.staffId);
                    return (
                    <tr key={e.staffId} className="hover:bg-slate-50/60">
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">{e.name}</div>
                        <div className="text-[11px] text-slate-500">
                          <span className="font-mono-num">{e.employeeCode}</span> · {e.designation}
                        </div>
                        {(staffMeta?.bankAccountNo || staffMeta?.mobileBankingNo) && (
                          <div className="text-[10px] text-slate-500 font-mono-num mt-0.5">
                            {staffMeta.bankAccountNo
                              ? `${staffMeta.bankName || 'Bank'}: ${staffMeta.bankAccountNo}`
                              : ''}
                            {staffMeta.bankAccountNo && staffMeta.mobileBankingNo ? ' · ' : ''}
                            {staffMeta.mobileBankingNo ? `MFS: ${staffMeta.mobileBankingNo}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-slate-700">
                        ৳{(e.basicSalary + e.allowances).toLocaleString('en-US')}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={0}
                          disabled={!canEdit}
                          value={e.bonus}
                          onChange={(ev) =>
                            updatePayrollEntry(e.staffId, { bonus: Math.max(0, Number(ev.target.value) || 0) })
                          }
                          className="w-20 px-2 py-1 text-right border border-slate-300 rounded font-mono-num bg-white"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <input
                          type="text" inputMode="decimal" data-en-num="dec" lang="en"
                          min={0}
                          disabled={!canEdit}
                          value={e.deductions}
                          onChange={(ev) =>
                            updatePayrollEntry(e.staffId, {
                              deductions: Math.max(0, Number(ev.target.value) || 0),
                            })
                          }
                          className="w-20 px-2 py-1 text-right border border-slate-300 rounded font-mono-num bg-white"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num font-bold text-slate-900">
                        ৳{e.netPay.toLocaleString('en-US')}
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          disabled={!canEdit}
                          value={e.paymentMethod}
                          onChange={(ev) =>
                            updatePayrollEntry(e.staffId, {
                              paymentMethod: ev.target.value as 'Cash' | 'Bank' | 'Mobile Banking',
                            })
                          }
                          className="px-2 py-1 border border-slate-300 rounded bg-white"
                        >
                          <option value="Cash">Cash</option>
                          <option value="Bank">Bank</option>
                          <option value="Mobile Banking">Mobile Banking</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() =>
                            updatePayrollEntry(e.staffId, {
                              status: e.status === 'paid' ? 'pending' : 'paid',
                            })
                          }
                          className={`px-2.5 py-1 text-[11px] font-semibold rounded border ${
                            e.status === 'paid'
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white text-amber-700 border-amber-300 hover:bg-amber-50'
                          }`}
                        >
                          {e.status === 'paid' ? 'Paid' : 'Pending'}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => setPayslipEntry(e)}
                          className="inline-flex items-center gap-1 text-[#2563eb] hover:underline font-semibold"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>Slip</span>
                        </button>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
      </div>

      {/* Printable Payslip Modal */}
      {payslipEntry && (() => {
        const slipStaff = staffById.get(payslipEntry.staffId);
        return (
        <div className="ip-anim-backdrop fixed inset-0 z-50 bg-slate-900/50 print:static print:bg-white flex items-center justify-center p-3 sm:p-4 print:p-0">
          <div className="ip-anim-modal bg-white border border-slate-200 print:border-slate-300 rounded-2xl print:rounded-none max-w-lg w-full max-h-[90dvh] print:max-h-none overflow-y-auto shadow-lg print:shadow-none">
            <div className="print:hidden px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white">
              <div className="text-sm font-bold text-slate-900">Employee Salary Payslip</div>
              <button
                type="button"
                onClick={() => setPayslipEntry(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 sm:p-6 space-y-4 text-xs">
              <div className="text-center border-b border-slate-200 pb-3">
                <div className="text-base font-bold text-slate-900">{institute.name}</div>
                <div className="text-slate-500 mt-0.5">{institute.address}</div>
                <div className="font-semibold text-[#2563eb] mt-1 font-mono-num">
                  Salary Month: {payMonth}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-700">
                <div>
                  Employee: <strong className="text-slate-900">{payslipEntry.name}</strong>
                </div>
                <div>
                  ID: <strong className="font-mono-num text-slate-900">{payslipEntry.employeeCode}</strong>
                </div>
                <div>
                  Designation: <strong className="text-slate-900">{payslipEntry.designation}</strong>
                </div>
                <div>
                  Status: <strong className="capitalize text-slate-900">{payslipEntry.status}</strong>
                </div>
                {slipStaff?.bankAccountNo && (
                  <div>
                    Bank:{' '}
                    <strong className="font-mono-num text-slate-900">
                      {slipStaff.bankName ? `${slipStaff.bankName} · ` : ''}
                      {slipStaff.bankAccountNo}
                    </strong>
                  </div>
                )}
                {slipStaff?.mobileBankingNo && (
                  <div>
                    MFS / Mobile Bank:{' '}
                    <strong className="font-mono-num text-slate-900">{slipStaff.mobileBankingNo}</strong>
                  </div>
                )}
              </div>

              <table className="w-full border border-slate-200 text-xs">
                <tbody className="divide-y divide-slate-200">
                  <tr>
                    <td className="py-2 px-3 text-slate-600">Basic Salary</td>
                    <td className="py-2 px-3 text-right font-mono-num font-semibold">
                      ৳{payslipEntry.basicSalary.toLocaleString('en-US')}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-slate-600">House Rent &amp; Allowances</td>
                    <td className="py-2 px-3 text-right font-mono-num font-semibold">
                      ৳{payslipEntry.allowances.toLocaleString('en-US')}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-slate-600">Bonus / Festival Allowance</td>
                    <td className="py-2 px-3 text-right font-mono-num font-semibold text-emerald-700">
                      + ৳{payslipEntry.bonus.toLocaleString('en-US')}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-slate-600">Deductions / Advance</td>
                    <td className="py-2 px-3 text-right font-mono-num font-semibold text-rose-700">
                      - ৳{payslipEntry.deductions.toLocaleString('en-US')}
                    </td>
                  </tr>
                  <tr className="bg-slate-50">
                    <td className="py-2.5 px-3 font-bold text-slate-900">Net Payable Amount</td>
                    <td className="py-2.5 px-3 text-right font-mono-num font-bold text-sm text-[#2563eb]">
                      ৳{payslipEntry.netPay.toLocaleString('en-US')}
                    </td>
                  </tr>
                </tbody>
              </table>

              <div className="flex items-center justify-between pt-4 text-[11px] text-slate-500">
                <span>Payment Method: {payslipEntry.paymentMethod}</span>
                <span>{payslipEntry.paidDate ? `Paid on ${payslipEntry.paidDate}` : 'Pending Payout'}</span>
              </div>

              <div className="print:hidden flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Payslip</span>
                </button>
              </div>
            </div>
          </div>
        </div>
        );
      })()}
    </div>
  );
};
