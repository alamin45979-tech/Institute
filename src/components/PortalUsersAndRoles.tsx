import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { useLanguage } from '../lib/i18n';
import {
  createStaffPortalClaim,
  deleteInstituteMember,
  deleteStaffPortalClaim,
  listInstituteStaffClaims,
  updateInstituteMember,
} from '../services/portalService';
import { saveRolePermissions } from '../services/hrService';
import type {
  Institute,
  InstituteClaim,
  InstituteMember,
  MemberRole,
  PermissionLevel,
  PermissionModuleKey,
  RolePermissionsPayload,
} from '../types/portal';

interface PortalUsersAndRolesProps {
  initialTab?: 'users' | 'matrix';
  institute: Institute;
  currentUid: string;
  canManageUsers: boolean;
  members: InstituteMember[];
  loadingMembers: boolean;
  rolePermissions: RolePermissionsPayload;
  onMembersReload: () => Promise<void>;
  onPermissionsUpdated: (next: RolePermissionsPayload) => void;
}

const PERMISSION_MODULES: { key: PermissionModuleKey; label: string; desc: string }[] = [
  { key: 'students', label: 'Student Management', desc: 'Enrollment, directory, edit & promotion' },
  { key: 'attendance', label: 'Attendance & Leave', desc: 'Student attendance sheets, reports & leaves' },
  { key: 'hr', label: 'Human Resource', desc: 'Staff directory, teacher mapping & staff attendance' },
  { key: 'payroll', label: 'Salary & Payroll', desc: 'Monthly salary sheets, bonuses & payslips' },
  { key: 'exams', label: 'Exam & Result', desc: 'Exam schedules, mark entry & results' },
  { key: 'fees', label: 'Fees Management', desc: 'Fee mapping, waivers & collection' },
  { key: 'accounts', label: 'General Accounts', desc: 'Vouchers & cash flow ledgers' },
  { key: 'settings', label: 'Master Settings', desc: 'Class mapping, subjects & calendar' },
];

const CONFIGURABLE_ROLES: { key: 'teacher' | 'accountant' | 'staff'; label: string }[] = [
  { key: 'teacher', label: 'Teacher' },
  { key: 'accountant', label: 'Accountant' },
  { key: 'staff', label: 'Office Staff' },
];

export const PortalUsersAndRoles: React.FC<PortalUsersAndRolesProps> = ({
  initialTab,
  institute,
  currentUid,
  canManageUsers,
  members,
  loadingMembers,
  rolePermissions,
  onMembersReload,
  onPermissionsUpdated,
}) => {
  const { tx } = useLanguage();
  const [subTab, setSubTab] = useState<'users' | 'matrix'>(initialTab || 'users');
  const [draftMatrix, setDraftMatrix] = useState<RolePermissionsPayload>(rolePermissions);

  useEffect(() => {
    if (initialTab) setSubTab(initialTab);
  }, [initialTab]);

  // Issue Staff Credential form
  const [credUsername, setCredUsername] = useState(`${institute.code}_teacher`);
  const [credPassword, setCredPassword] = useState('');
  const [credRole, setCredRole] = useState<'teacher' | 'accountant' | 'staff'>('teacher');
  const [issuedCred, setIssuedCred] = useState<{
    username: string;
    password: string;
    role: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  // Active staff claims management
  const [staffClaims, setStaffClaims] = useState<InstituteClaim[]>([]);
  const [loadingClaims, setLoadingClaims] = useState(false);
  const [confirmDeleteMemberUid, setConfirmDeleteMemberUid] = useState<string | null>(null);
  const [confirmRevokeClaimId, setConfirmRevokeClaimId] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadStaffClaims = useCallback(async () => {
    if (!canManageUsers) return;
    setLoadingClaims(true);
    try {
      const list = await listInstituteStaffClaims(institute.id);
      setStaffClaims(list);
    } catch {
      setStaffClaims([]);
    } finally {
      setLoadingClaims(false);
    }
  }, [canManageUsers, institute.id]);

  useEffect(() => {
    void loadStaffClaims();
  }, [loadStaffClaims]);

  const generatePass = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = 'ST-';
    for (let i = 0; i < 6; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    setCredPassword(out);
  };

  const handleUpdateMember = async (
    uid: string,
    patch: Partial<{ role: MemberRole; active: boolean }>
  ) => {
    if (!canManageUsers) return;
    setSaving(true);
    setFeedback(null);
    try {
      await updateInstituteMember(institute.id, uid, patch);
      await onMembersReload();
      setFeedback({ type: 'success', text: tx('Member access updated.', 'অ্যাকাউন্টের অ্যাক্সেস আপডেট হয়েছে।') });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update member role.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMember = async (uid: string) => {
    if (!canManageUsers || uid === currentUid) return;
    setSaving(true);
    setFeedback(null);
    try {
      await deleteInstituteMember(institute.id, uid);
      setConfirmDeleteMemberUid(null);
      await onMembersReload();
      setFeedback({ type: 'success', text: tx('Linked account record removed.', 'সংযুক্ত অ্যাকাউন্ট রেকর্ড মুছে ফেলা হয়েছে।') });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete linked account.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeStaffClaim = async (claimId: string) => {
    if (!canManageUsers) return;
    setSaving(true);
    setFeedback(null);
    try {
      await deleteStaffPortalClaim(claimId);
      setConfirmRevokeClaimId(null);
      await loadStaffClaims();
      setFeedback({
        type: 'success',
        text: tx(
          'Staff login credential revoked. New logins with that password are blocked.',
          'স্টাফ লগইন পাসওয়ার্ড বাতিল করা হয়েছে। ঐ পাসওয়ার্ড দিয়ে আর লগইন করা যাবে না।'
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to revoke credential.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleIssueCredential = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageUsers) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await createStaffPortalClaim(
        institute,
        currentUid,
        credUsername,
        credPassword,
        credRole
      );
      setIssuedCred({
        username: res.username,
        password: credPassword,
        role: credRole,
      });
      setCredPassword('');
      await loadStaffClaims();
      setFeedback({
        type: 'success',
        text: tx(
          `Issued ${credRole} portal credential (${res.username}). Share it with your team member.`,
          `${res.username}-এর জন্য নতুন লগইন তথ্য তৈরি হয়েছে। এটি স্টাফের সাথে শেয়ার করুন।`
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to issue credential.',
      });
    } finally {
      setSaving(false);
    }
  };

  const setLevel = (
    role: 'teacher' | 'accountant' | 'staff',
    moduleKey: PermissionModuleKey,
    level: PermissionLevel
  ) => {
    setDraftMatrix((prev) => ({
      matrix: {
        ...prev.matrix,
        [role]: {
          ...prev.matrix[role],
          [moduleKey]: level,
        },
      },
    }));
  };

  const handleSaveMatrix = async () => {
    if (!canManageUsers) return;
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await saveRolePermissions(institute.id, currentUid, draftMatrix);
      onPermissionsUpdated(saved);
      setFeedback({
        type: 'success',
        text: tx(
          'Role permission matrix saved and enforced immediately.',
          'ভূমিকাভিত্তিক অনুমতি সেটিংস সংরক্ষণ ও কার্যকর হয়েছে।'
        ),
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save permission matrix.',
      });
    } finally {
      setSaving(false);
    }
  };

  const copyIssued = async () => {
    if (!issuedCred) return;
    const text = `Portal Login for ${institute.name}\nRole: ${issuedCred.role}\nUsername: ${issuedCred.username}\nPassword: ${issuedCred.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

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
          <h1 className="text-base font-bold text-slate-900">
            {tx('Portal Users & Role Permissions', 'পোর্টাল ইউজার ও অ্যাক্সেস নিয়ন্ত্রণ')}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {tx(
              'Issue staff login credentials, manage active accounts, and configure module-level view/edit permissions.',
              'শিক্ষক ও স্টাফদের লগইন ইউজারনেম-পাসওয়ার্ড তৈরি, সক্রিয় অ্যাকাউন্ট পরিচালনা ও মডিউল অনুমতি নির্ধারণ করুন।'
            )}
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 p-0.5 bg-slate-50 self-start max-w-full">
          <button
            type="button"
            onClick={() => setSubTab('users')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              subTab === 'users'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tx(`Portal Users (${members.length})`, `পোর্টাল ইউজার (${members.length})`)}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('matrix')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
              subTab === 'matrix'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tx('Role Permission Matrix', 'রোল পারমিশন ম্যাট্রিক্স')}
          </button>
        </div>
      </div>

      {subTab === 'users' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {canManageUsers && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 h-fit">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <KeyRound className="w-4 h-4 text-[#2563eb]" />
                <span>{tx('Create Staff Login Access', 'স্টাফ লগইন অ্যাক্সেস তৈরি করুন')}</span>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                {tx(
                  'Create a username and password for a Teacher, Accountant, or Office Staff member. Share these credentials so they can sign in directly at the Admin / Teacher Login page.',
                  'শিক্ষক, হিসাবরক্ষক বা অফিস স্টাফের জন্য ইউজারনেম ও পাসওয়ার্ড তৈরি করুন। তারা পোর্টালের "অ্যাডমিন / শিক্ষক লগইন" পেজে গিয়ে সরাসরি এই ইউজারনেম ও পাসওয়ার্ড দিয়ে প্রবেশ করতে পারবেন।'
                )}
              </p>

              <form onSubmit={handleIssueCredential} className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {tx('Assign Role', 'ভূমিকা (Role)')}
                  </label>
                  <select
                    value={credRole}
                    onChange={(e) => {
                      const r = e.target.value as 'teacher' | 'accountant' | 'staff';
                      setCredRole(r);
                      setCredUsername(`${institute.code}_${r}`);
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="teacher">{tx('Teacher', 'শিক্ষক')}</option>
                    <option value="accountant">{tx('Accountant', 'হিসাবরক্ষক')}</option>
                    <option value="staff">{tx('Office Staff', 'অফিস স্টাফ')}</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {tx('Portal Username', 'পোর্টাল ইউজারনেম')}
                  </label>
                  <input
                    type="text"
                    required
                    value={credUsername}
                    onChange={(e) => setCredUsername(e.target.value)}
                    placeholder="e.g., 10199_teacher1"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-semibold text-slate-700">
                      {tx('Portal Password', 'পাসওয়ার্ড')}
                    </label>
                    <button
                      type="button"
                      onClick={generatePass}
                      className="text-[11px] font-semibold text-[#2563eb] hover:underline"
                    >
                      {tx('Generate', 'তৈরি করুন')}
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    minLength={6}
                    value={credPassword}
                    onChange={(e) => setCredPassword(e.target.value)}
                    placeholder={tx('Minimum 6 characters', 'কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড')}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="w-full py-2 px-4 bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-semibold rounded-lg disabled:opacity-50"
                >
                  {saving
                    ? tx('Issuing...', 'তৈরি হচ্ছে...')
                    : tx('Issue Staff Credential', 'লগইন তথ্য তৈরি করুন')}
                </button>
              </form>

              {issuedCred && (
                <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-blue-900 capitalize">
                      New {issuedCred.role} Credential
                    </span>
                    <button
                      type="button"
                      onClick={copyIssued}
                      className="inline-flex items-center gap-1 text-blue-800 hover:underline font-semibold"
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copied ? tx('Copied', 'কপি হয়েছে') : tx('Copy', 'কপি')}</span>
                    </button>
                  </div>
                  <div className="font-mono-num text-blue-950">
                    Username: <strong>{issuedCred.username}</strong>
                  </div>
                  <div className="font-mono-num text-blue-950">
                    Password: <strong>{issuedCred.password}</strong>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className={`${canManageUsers ? 'lg:col-span-2' : 'lg:col-span-3'} space-y-5`}>
            {/* Linked Portal Accounts */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#2563eb]" />
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      {tx('Linked Portal Sessions', 'পোর্টালে লগইনকৃত অ্যাকাউন্ট')}
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {tx(
                        'Each browser/device sign-in creates a session entry. You can disable or remove old sessions anytime.',
                        'প্রতিটি ব্রাউজার/ডিভাইস থেকে লগইন করলে এখানে একটি সেশন যুক্ত হয়। পুরোনো বা অতিরিক্ত সেশন এখান থেকে বন্ধ বা মুছে ফেলা যাবে।'
                      )}
                    </p>
                  </div>
                </div>
                <span className="text-xs text-slate-500 font-mono-num shrink-0">
                  {members.length} {tx('accounts', 'টি অ্যাকাউন্ট')}
                </span>
              </div>

              {loadingMembers ? (
                <div className="p-6 text-xs text-slate-500">{tx('Loading portal members...', 'অ্যাকাউন্ট লোড হচ্ছে...')}</div>
              ) : (
                <>
                  {/* Mobile cards */}
                  <div className="md:hidden divide-y divide-slate-200">
                    {members.map((m) => {
                      const isSelf = m.uid === currentUid;
                      return (
                        <div key={m.uid} className="p-3.5 space-y-2.5 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 truncate">
                                {m.displayName}{' '}
                                {isSelf && (
                                  <span className="text-[10px] text-[#2563eb]">({tx('You', 'আপনি')})</span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">{m.email}</div>
                              <div className="text-[11px] font-mono-num text-slate-600 mt-0.5">
                                {m.username}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={!canManageUsers || saving || isSelf}
                              onClick={() => handleUpdateMember(m.uid, { active: !m.active })}
                              className={`text-[11px] font-semibold shrink-0 disabled:opacity-60 ${
                                m.active ? 'text-emerald-700' : 'text-rose-600'
                              }`}
                            >
                              {m.active ? tx('Active', 'সক্রিয়') : tx('Disabled', 'নিষ্ক্রিয়')}
                            </button>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <select
                              value={m.role}
                              disabled={!canManageUsers || saving || isSelf}
                              onChange={(e) =>
                                handleUpdateMember(m.uid, { role: e.target.value as MemberRole })
                              }
                              className="px-2.5 py-1.5 border border-slate-300 rounded bg-white text-xs disabled:opacity-60"
                            >
                              <option value="admin">Admin</option>
                              <option value="teacher">Teacher</option>
                              <option value="accountant">Accountant</option>
                              <option value="staff">Staff</option>
                            </select>
                            {canManageUsers && !isSelf && (
                              confirmDeleteMemberUid === m.uid ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => void handleDeleteMember(m.uid)}
                                    className="px-2.5 py-1 rounded bg-rose-600 text-white text-[11px] font-semibold hover:bg-rose-700"
                                  >
                                    {tx('Remove', 'মুছুন')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteMemberUid(null)}
                                    className="px-2.5 py-1 rounded border border-slate-300 text-slate-600 text-[11px]"
                                  >
                                    {tx('Cancel', 'বাতিল')}
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteMemberUid(m.uid)}
                                  className="inline-flex items-center gap-1 text-rose-600 border border-rose-200 px-2.5 py-1 rounded text-[11px]"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>{tx('Remove', 'মুছুন')}</span>
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {members.length === 0 && (
                      <div className="py-6 px-4 text-center text-xs text-slate-500">
                        {tx(
                          'No linked portal users yet. Share an institute username and password to sign in.',
                          'এখনো কোনো ইউজার সংযুক্ত হয়নি। লগইন করার জন্য ইউজারনেম ও পাসওয়ার্ড শেয়ার করুন।'
                        )}
                      </div>
                    )}
                  </div>

                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                          <th className="py-2.5 px-4">{tx('User', 'ব্যবহারকারী')}</th>
                          <th className="py-2.5 px-4">{tx('Username Used', 'ইউজারনেম')}</th>
                          <th className="py-2.5 px-4">{tx('Role', 'ভূমিকা')}</th>
                          <th className="py-2.5 px-4">{tx('Status', 'অবস্থা')}</th>
                          {canManageUsers && <th className="py-2.5 px-4 text-right">{tx('Action', 'অ্যাকশন')}</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {members.map((m) => {
                          const isSelf = m.uid === currentUid;
                          return (
                            <tr key={m.uid} className="hover:bg-slate-50/60">
                              <td className="py-3 px-4">
                                <div className="font-semibold text-slate-900">
                                  {m.displayName} {isSelf && <span className="text-[10px] text-[#2563eb]">({tx('You', 'আপনি')})</span>}
                                </div>
                                <div className="text-[11px] text-slate-500">{m.email}</div>
                              </td>
                              <td className="py-3 px-4 font-mono-num text-slate-700">{m.username}</td>
                              <td className="py-3 px-4">
                                <select
                                  value={m.role}
                                  disabled={!canManageUsers || saving || isSelf}
                                  onChange={(e) =>
                                    handleUpdateMember(m.uid, { role: e.target.value as MemberRole })
                                  }
                                  className="px-2 py-1 border border-slate-300 rounded bg-white text-xs disabled:opacity-60"
                                >
                                  <option value="admin">Admin</option>
                                  <option value="teacher">Teacher</option>
                                  <option value="accountant">Accountant</option>
                                  <option value="staff">Staff</option>
                                </select>
                              </td>
                              <td className="py-3 px-4">
                                <button
                                  type="button"
                                  disabled={!canManageUsers || saving || isSelf}
                                  onClick={() => handleUpdateMember(m.uid, { active: !m.active })}
                                  className={`font-semibold disabled:opacity-60 ${
                                    m.active ? 'text-emerald-700' : 'text-rose-600'
                                  }`}
                                >
                                  {m.active ? tx('Active', 'সক্রিয়') : tx('Disabled', 'নিষ্ক্রিয়')}
                                </button>
                              </td>
                              {canManageUsers && (
                                <td className="py-3 px-4 text-right">
                                  {isSelf ? (
                                    <span className="text-[11px] text-slate-400">—</span>
                                  ) : confirmDeleteMemberUid === m.uid ? (
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={saving}
                                        onClick={() => void handleDeleteMember(m.uid)}
                                        className="px-2 py-1 rounded bg-rose-600 text-white text-[11px] font-semibold hover:bg-rose-700"
                                      >
                                        {tx('Remove', 'মুছুন')}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteMemberUid(null)}
                                        className="px-2 py-1 rounded border border-slate-300 text-slate-600 text-[11px]"
                                      >
                                        {tx('Cancel', 'বাতিল')}
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteMemberUid(m.uid)}
                                      className="inline-flex items-center gap-1 text-slate-400 hover:text-rose-600 p-1 rounded"
                                      title={tx('Remove session record', 'সেশন মুছুন')}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                        {members.length === 0 && (
                          <tr>
                            <td colSpan={canManageUsers ? 5 : 4} className="py-6 text-center text-slate-500">
                              {tx(
                                'No linked portal users yet. Share an institute username and password to sign in.',
                                'এখনো কোনো ইউজার সংযুক্ত হয়নি। লগইন করার জন্য ইউজারনেম ও পাসওয়ার্ড শেয়ার করুন।'
                              )}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            {/* Active Staff Login Credentials */}
            {canManageUsers && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#2563eb]" />
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        {tx('Issued Staff Login Usernames', 'তৈরিকৃত স্টাফ লগইন তালিকা')}
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        {tx(
                          'Revoke old staff logins or pre-fill a username on the left to issue a fresh password.',
                          'পুরোনো স্টাফ লগইন বাতিল করুন অথবা নতুন পাসওয়ার্ড দিতে ইউজারনেম নির্বাচন করুন।'
                        )}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadStaffClaims()}
                    disabled={loadingClaims}
                    className="p-1.5 text-slate-500 hover:text-[#2563eb] border border-slate-200 rounded-lg"
                    title={tx('Refresh list', 'তালিকা রিফ্রেশ করুন')}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingClaims ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {loadingClaims ? (
                  <div className="p-5 text-xs text-slate-500">{tx('Loading staff logins...', 'লোড হচ্ছে...')}</div>
                ) : staffClaims.length === 0 ? (
                  <div className="p-5 text-xs text-slate-500 text-center">
                    {tx(
                      'No separate staff login usernames issued yet. Use the form on the left to create one.',
                      'এখনো কোনো স্টাফ লগইন তৈরি করা হয়নি। বামের ফর্ম থেকে নতুন স্টাফ ইউজারনেম তৈরি করুন।'
                    )}
                  </div>
                ) : (
                  <>
                    <div className="md:hidden divide-y divide-slate-200">
                      {staffClaims.map((claim) => (
                        <div key={claim.claimId} className="p-3.5 space-y-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-mono-num font-semibold text-slate-900 truncate">
                                {claim.username}
                              </div>
                              <div className="text-[11px] capitalize text-slate-500">{claim.role}</div>
                            </div>
                            <span
                              className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold ${
                                claim.active
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {claim.active ? tx('Active', 'সক্রিয়') : tx('Inactive', 'নিষ্ক্রিয়')}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                setCredRole(claim.role as 'teacher' | 'accountant' | 'staff');
                                setCredUsername(claim.username);
                                generatePass();
                              }}
                              className="px-2.5 py-1 rounded border border-blue-200 text-[#2563eb] hover:bg-blue-50 text-[11px] font-semibold"
                            >
                              {tx('New Pass', 'নতুন পাসওয়ার্ড')}
                            </button>
                            {confirmRevokeClaimId === claim.claimId ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => void handleRevokeStaffClaim(claim.claimId)}
                                  className="px-2.5 py-1 rounded bg-rose-600 text-white text-[11px] font-semibold"
                                >
                                  {tx('Revoke', 'বাতিল করুন')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRevokeClaimId(null)}
                                  className="px-2.5 py-1 rounded border border-slate-300 text-slate-600 text-[11px]"
                                >
                                  {tx('No', 'না')}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmRevokeClaimId(claim.claimId)}
                                className="px-2.5 py-1 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 text-[11px] font-semibold"
                              >
                                {tx('Revoke', 'বাতিল')}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                            <th className="py-2.5 px-4">{tx('Username', 'ইউজারনেম')}</th>
                            <th className="py-2.5 px-4">{tx('Role', 'ভূমিকা')}</th>
                            <th className="py-2.5 px-4">{tx('Status', 'অবস্থা')}</th>
                            <th className="py-2.5 px-4 text-right">{tx('Actions', 'অ্যাকশন')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {staffClaims.map((claim) => (
                            <tr key={claim.claimId} className="hover:bg-slate-50/60">
                              <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-900">
                                {claim.username}
                              </td>
                              <td className="py-2.5 px-4 capitalize text-slate-700">{claim.role}</td>
                              <td className="py-2.5 px-4">
                                <span
                                  className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold ${
                                    claim.active
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-slate-100 text-slate-500'
                                  }`}
                                >
                                  {claim.active ? tx('Active', 'সক্রিয়') : tx('Inactive', 'নিষ্ক্রিয়')}
                                </span>
                              </td>
                              <td className="py-2.5 px-4 text-right">
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCredRole(claim.role as 'teacher' | 'accountant' | 'staff');
                                      setCredUsername(claim.username);
                                      generatePass();
                                    }}
                                    className="px-2 py-1 rounded border border-blue-200 text-[#2563eb] hover:bg-blue-50 text-[11px] font-semibold"
                                  >
                                    {tx('New Pass', 'নতুন পাসওয়ার্ড')}
                                  </button>
                                  {confirmRevokeClaimId === claim.claimId ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={saving}
                                        onClick={() => void handleRevokeStaffClaim(claim.claimId)}
                                        className="px-2 py-1 rounded bg-rose-600 text-white text-[11px] font-semibold"
                                      >
                                        {tx('Revoke', 'বাতিল করুন')}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmRevokeClaimId(null)}
                                        className="px-2 py-1 rounded border border-slate-300 text-slate-600 text-[11px]"
                                      >
                                        {tx('No', 'না')}
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmRevokeClaimId(claim.claimId)}
                                      className="px-2 py-1 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 text-[11px] font-semibold"
                                    >
                                      {tx('Revoke', 'বাতিল')}
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#2563eb]" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {tx('Module Access Matrix', 'মডিউল অ্যাক্সেস ম্যাট্রিক্স')}
                </h2>
                <p className="text-xs text-slate-500">
                  {tx(
                    'Admin accounts always retain full access. Configure Teacher, Accountant, and Staff permissions below.',
                    'অ্যাডমিন অ্যাকাউন্টে সবসময় পূর্ণ অ্যাক্সেস থাকে। নিচে শিক্ষক, হিসাবরক্ষক ও স্টাফের অনুমতি নির্ধারণ করুন।'
                  )}
                </p>
              </div>
            </div>
            {canManageUsers && (
              <button
                type="button"
                onClick={handleSaveMatrix}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg disabled:opacity-50 self-start"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? tx('Saving...', 'সংরক্ষণ হচ্ছে...') : tx('Save Permissions', 'অনুমতি সংরক্ষণ করুন')}</span>
              </button>
            )}
          </div>

          {/* Mobile cards for Role Matrix */}
          <div className="md:hidden divide-y divide-slate-200">
            {PERMISSION_MODULES.map((mod) => (
              <div key={mod.key} className="p-3.5 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">{mod.label}</div>
                    <div className="text-[11px] text-slate-500">{mod.desc}</div>
                  </div>
                  <span className="text-[11px] font-semibold text-emerald-700 shrink-0">
                    Admin: Full
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {CONFIGURABLE_ROLES.map((r) => {
                    const val = draftMatrix.matrix[r.key][mod.key];
                    return (
                      <div key={r.key} className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-slate-600">{r.label}</span>
                        <select
                          value={val}
                          disabled={!canManageUsers}
                          onChange={(e) =>
                            setLevel(r.key, mod.key, e.target.value as PermissionLevel)
                          }
                          className={`px-2.5 py-1.5 border rounded-lg text-xs font-medium bg-white ${
                            val === 'edit'
                              ? 'border-emerald-300 text-emerald-800'
                              : val === 'view'
                                ? 'border-blue-300 text-blue-800'
                                : 'border-slate-300 text-slate-500'
                          }`}
                        >
                          <option value="none">No Access</option>
                          <option value="view">View Only</option>
                          <option value="edit">Full Edit</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-3 px-4">Module</th>
                  <th className="py-3 px-4 text-center">Admin</th>
                  {CONFIGURABLE_ROLES.map((r) => (
                    <th key={r.key} className="py-3 px-4 text-center">
                      {r.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {PERMISSION_MODULES.map((mod) => (
                  <tr key={mod.key} className="hover:bg-slate-50/50">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{mod.label}</div>
                      <div className="text-[11px] text-slate-500">{mod.desc}</div>
                    </td>
                    <td className="py-3 px-4 text-center font-semibold text-emerald-700">
                      Full Edit
                    </td>
                    {CONFIGURABLE_ROLES.map((r) => {
                      const val = draftMatrix.matrix[r.key][mod.key];
                      return (
                        <td key={r.key} className="py-3 px-4 text-center">
                          <select
                            value={val}
                            disabled={!canManageUsers}
                            onChange={(e) =>
                              setLevel(r.key, mod.key, e.target.value as PermissionLevel)
                            }
                            className={`px-2.5 py-1.5 border rounded-lg text-xs font-medium bg-white ${
                              val === 'edit'
                                ? 'border-emerald-300 text-emerald-800'
                                : val === 'view'
                                  ? 'border-blue-300 text-blue-800'
                                  : 'border-slate-300 text-slate-500'
                            }`}
                          >
                            <option value="none">No Access</option>
                            <option value="view">View Only</option>
                            <option value="edit">Full Edit</option>
                          </select>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
