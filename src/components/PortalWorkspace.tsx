import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Ban,
  Bell,
  CalendarCheck,
  ChevronRight,
  CreditCard,
  Home,
  KeyRound,
  Layers,
  LayoutGrid,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  Shield,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { ALL_PORTAL_MODULES, DEFAULT_ROLE_PERMISSIONS, SIDEBAR_SECTIONS } from '../lib/defaults';
import { getSidebarGroupIcon, getSidebarItemIcon } from '../lib/sidebarIcons';
import {
  LanguageToggle,
  MODULE_LABEL_BN,
  SIDEBAR_GROUP_BN,
  SIDEBAR_ITEM_BN,
  SIDEBAR_SECTION_BN,
  useLanguage,
} from '../lib/i18n';
import {
  clearLastScreen,
  loadLastScreen,
  saveLastScreen,
  saveSupportInstituteId,
} from '../lib/sessionRestore';
import { getExamSetup } from '../services/examService';
import { getAccountsSetup, getFeeConfig } from '../services/financeService';
import { getAcademicConfig, listInstituteMembers } from '../services/portalService';
import { getHrAssignments, getHrDirectory, getRolePermissions } from '../services/hrService';
import {
  getAttendanceMonthSummary,
  loadAllStudents,
  makeMonthId,
} from '../services/studentService';
import {
  getAdmissionConfig,
  getLayoutConfig,
  getRoutineConfig,
  getSmsConfig,
} from '../services/utilitiesService';
import type {
  AcademicMasterPayload,
  AccountsSetupPayload,
  AdmissionConfigPayload,
  AttendanceDailyTotal,
  CalendarPayload,
  ClassMappingsPayload,
  ExamSetupPayload,
  FeeConfigPayload,
  HrAssignmentsPayload,
  Institute,
  InstituteMember,
  InstituteStats,
  LayoutConfigPayload,
  MemberRole,
  PermissionLevel,
  PermissionModuleKey,
  RolePermissionsPayload,
  RoutineConfigPayload,
  ScreenId,
  SidebarNavItem,
  SmsConfigPayload,
  StaffMemberRecord,
  StudentRecord,
  SubjectsPayload,
} from '../types/portal';
import type { AccountsReferenceScreen } from './AccountsReferenceSuite';
import type { AdminReferenceMode } from './AdminReferenceSuite';
import type { ExamProcessReportScreen } from './ExamProcessAndReportsSuite';
import type { ExamSettingScreen } from './ExamSettingsSuite';
import type { FeesReferenceScreen } from './FeesReferenceSuite';
import { InstituteHome } from './InstituteHome';
import type { OpenPaymentScreen } from './OpenPaymentSuite';
import type { UtilitiesReferenceMode } from './UtilitiesReferenceSuite';

const AccountsManager = lazy(() =>
  import('./AccountsManager').then((m) => ({ default: m.AccountsManager }))
);
const AccountsReferenceSuite = lazy(() =>
  import('./AccountsReferenceSuite').then((m) => ({ default: m.AccountsReferenceSuite }))
);
const AdminReferenceSuite = lazy(() =>
  import('./AdminReferenceSuite').then((m) => ({ default: m.AdminReferenceSuite }))
);
const AttendanceManager = lazy(() =>
  import('./AttendanceManager').then((m) => ({ default: m.AttendanceManager }))
);
const ExamMarksManager = lazy(() =>
  import('./ExamMarksManager').then((m) => ({ default: m.ExamMarksManager }))
);
const ExamProcessAndReportsSuite = lazy(() =>
  import('./ExamProcessAndReportsSuite').then((m) => ({ default: m.ExamProcessAndReportsSuite }))
);
const ExamReportsManager = lazy(() =>
  import('./ExamReportsManager').then((m) => ({ default: m.ExamReportsManager }))
);
const ExamSettingsSuite = lazy(() =>
  import('./ExamSettingsSuite').then((m) => ({ default: m.ExamSettingsSuite }))
);
const ExamSetupManager = lazy(() =>
  import('./ExamSetupManager').then((m) => ({ default: m.ExamSetupManager }))
);
const SemExamCreatePage = lazy(() =>
  import('./SemesterExamStartupPages').then((m) => ({ default: m.SemExamCreatePage }))
);
const SemExamAssignPage = lazy(() =>
  import('./SemesterExamStartupPages').then((m) => ({ default: m.SemExamAssignPage }))
);
const SemExamCodePage = lazy(() =>
  import('./SemesterExamStartupPages').then((m) => ({ default: m.SemExamCodePage }))
);
const SemExamGradePage = lazy(() =>
  import('./SemesterExamStartupPages').then((m) => ({ default: m.SemExamGradePage }))
);
const SemCtMappingPage = lazy(() =>
  import('./SemesterExamConfigPages').then((m) => ({ default: m.SemCtMappingPage }))
);
const SemExamConfigurePage = lazy(() =>
  import('./SemesterExamConfigPages').then((m) => ({ default: m.SemExamConfigurePage }))
);
const SemMarkConfigurePage = lazy(() =>
  import('./SemesterExamConfigPages').then((m) => ({ default: m.SemMarkConfigurePage }))
);
const SemExamDatePage = lazy(() =>
  import('./SemesterExamExtraPages').then((m) => ({ default: m.SemExamDatePage }))
);
const SemManualAttPage = lazy(() =>
  import('./SemesterExamExtraPages').then((m) => ({ default: m.SemManualAttPage }))
);
const SemGraceMarkPage = lazy(() =>
  import('./SemesterExamExtraPages').then((m) => ({ default: m.SemGraceMarkPage }))
);
const SemMarkInputPage = lazy(() =>
  import('./SemesterExamMarkInputPage').then((m) => ({ default: m.SemMarkInputPage }))
);
const SemMarkProcessPage = lazy(() =>
  import('./SemesterExamProcessPages').then((m) => ({ default: m.SemMarkProcessPage }))
);
const SemResultProcessPage = lazy(() =>
  import('./SemesterExamProcessPages').then((m) => ({ default: m.SemResultProcessPage }))
);
const SemMeritProcessPage = lazy(() =>
  import('./SemesterExamProcessPages').then((m) => ({ default: m.SemMeritProcessPage }))
);
const SemBlankMarkSheetPage = lazy(() =>
  import('./SemesterExamReportSummaryPages').then((m) => ({ default: m.SemBlankMarkSheetPage }))
);
const SemUnassignedMarksPage = lazy(() =>
  import('./SemesterExamReportSummaryPages').then((m) => ({ default: m.SemUnassignedMarksPage }))
);
const SemPassFailInfoPage = lazy(() =>
  import('./SemesterExamReportSummaryPages').then((m) => ({ default: m.SemPassFailInfoPage }))
);
const SemGradingInfoPage = lazy(() =>
  import('./SemesterExamReportSummaryPages').then((m) => ({ default: m.SemGradingInfoPage }))
);
const SemMeritListPage = lazy(() =>
  import('./SemesterExamReportDetailsPages').then((m) => ({ default: m.SemMeritListPage }))
);
const SemResultInfoPage = lazy(() =>
  import('./SemesterExamReportDetailsPages').then((m) => ({ default: m.SemResultInfoPage }))
);
const SemFailListPage = lazy(() =>
  import('./SemesterExamReportDetailsPages').then((m) => ({ default: m.SemFailListPage }))
);
const FeesManager = lazy(() =>
  import('./FeesManager').then((m) => ({ default: m.FeesManager }))
);
const FeesReferenceSuite = lazy(() =>
  import('./FeesReferenceSuite').then((m) => ({ default: m.FeesReferenceSuite }))
);
const HrAttendanceSuite = lazy(() =>
  import('./HrAttendanceSuite').then((m) => ({ default: m.HrAttendanceSuite }))
);
const HrOperationsManager = lazy(() =>
  import('./HrOperationsManager').then((m) => ({ default: m.HrOperationsManager }))
);
const HrReferenceSuite = lazy(() =>
  import('./HrReferenceSuite').then((m) => ({ default: m.HrReferenceSuite }))
);
const HrStaffManager = lazy(() =>
  import('./HrStaffManager').then((m) => ({ default: m.HrStaffManager }))
);
const InstituteDashboard = lazy(() =>
  import('./InstituteDashboard').then((m) => ({ default: m.InstituteDashboard }))
);
const MasterSettings = lazy(() =>
  import('./MasterSettings').then((m) => ({ default: m.MasterSettings }))
);
const OpenPaymentSuite = lazy(() =>
  import('./OpenPaymentSuite').then((m) => ({ default: m.OpenPaymentSuite }))
);
const PortalUsersAndRoles = lazy(() =>
  import('./PortalUsersAndRoles').then((m) => ({ default: m.PortalUsersAndRoles }))
);
const RoutineAndLayoutManager = lazy(() =>
  import('./RoutineAndLayoutManager').then((m) => ({ default: m.RoutineAndLayoutManager }))
);
const SmsAndAdmissionManager = lazy(() =>
  import('./SmsAndAdmissionManager').then((m) => ({ default: m.SmsAndAdmissionManager }))
);
const StudentAttendanceSuite = lazy(() =>
  import('./StudentAttendanceSuite').then((m) => ({ default: m.StudentAttendanceSuite }))
);
const StudentDirectory = lazy(() =>
  import('./StudentDirectory').then((m) => ({ default: m.StudentDirectory }))
);
const StudentEnrollment = lazy(() =>
  import('./StudentEnrollment').then((m) => ({ default: m.StudentEnrollment }))
);
const StudentInfoSuite = lazy(() =>
  import('./StudentInfoSuite').then((m) => ({ default: m.StudentInfoSuite }))
);
const UtilitiesReferenceSuite = lazy(() =>
  import('./UtilitiesReferenceSuite').then((m) => ({ default: m.UtilitiesReferenceSuite }))
);

interface PortalWorkspaceProps {
  institute: Institute;
  currentUid: string;
  currentEmail: string;
  currentDisplayName?: string;
  currentRole: MemberRole | 'superadmin';
  isSupportMode: boolean;
  onExitSupportMode: () => void;
  onSignOut: () => Promise<void>;
  onInstitutePatched: (patch: Partial<Institute>) => void;
}

const STATIC_SCREEN_IDS: ReadonlySet<string> = new Set([
  'home',
  'dashboard',
  'view-profile',
  'help-subscription',
  'portal-users',
  'stu-promotion',
  'att-reports',
  'hr-att',
  'exam-setup',
  'exam-marks',
  'exam-reports',
  'fee-setup',
  'fee-collect',
  'acc-voucher',
  'acc-reports',
  'routine-manage',
  'layout-cards',
  'msg-sms',
  'adm-online',
]);

const collectSidebarScreenIds = (nodes: SidebarNavItem[], acc: Set<string>) => {
  for (const n of nodes) {
    if (n.screen && n.screen !== 'coming-soon') acc.add(n.screen);
    if (n.children) collectSidebarScreenIds(n.children, acc);
  }
};

const KNOWN_SCREEN_IDS: ReadonlySet<string> = (() => {
  const set = new Set<string>(STATIC_SCREEN_IDS);
  for (const sec of SIDEBAR_SECTIONS) {
    for (const grp of sec.groups) {
      collectSidebarScreenIds(grp.children, set);
    }
  }
  return set;
})();

const parseScreenFromLocation = (): ScreenId => {
  if (typeof window === 'undefined') return 'home';
  const raw = new URLSearchParams(window.location.search).get('screen');
  if (raw && KNOWN_SCREEN_IDS.has(raw)) {
    return raw as ScreenId;
  }
  return 'home';
};

const buildScreenUrl = (screen: ScreenId): string => {
  if (typeof window === 'undefined') return '/';
  const url = new URL(window.location.href);
  if (screen === 'home') {
    url.searchParams.delete('screen');
  } else {
    url.searchParams.set('screen', screen);
  }
  const qs = url.searchParams.toString();
  return `${url.pathname}${qs ? `?${qs}` : ''}${url.hash}`;
};

const clearScreenQueryParam = () => {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (url.searchParams.has('screen')) {
    url.searchParams.delete('screen');
    const qs = url.searchParams.toString();
    window.history.replaceState(null, '', `${url.pathname}${qs ? `?${qs}` : ''}${url.hash}`);
  }
};

type WorkspaceResourceKey =
  | 'mappings'
  | 'subjects'
  | 'staff'
  | 'hrAssignments'
  | 'examSetup'
  | 'feeConfig'
  | 'accountsSetup'
  | 'routineConfig'
  | 'layoutConfig'
  | 'smsConfig'
  | 'admissionConfig'
  | 'students'
  | 'todayAttendance';

const getRequiredResourcesForScreen = (screen: ScreenId): WorkspaceResourceKey[] => {
  if (
    screen === 'home' ||
    screen === 'help-subscription' ||
    screen === 'portal-users' ||
    screen === 'um-create-role' ||
    screen === 'um-create-user' ||
    screen === 'coming-soon'
  ) {
    return [];
  }
  if (screen === 'view-profile') return ['staff'];
  if (screen === 'dashboard') {
    return [
      'mappings',
      'subjects',
      'examSetup',
      'feeConfig',
      'smsConfig',
      'staff',
      'students',
      'todayAttendance',
    ];
  }
  if (
    screen === 'ms-fourth-subject-assign' ||
    screen === 'ms-irregular-assign' ||
    screen === 'ms-irregular-update'
  ) {
    return ['mappings', 'subjects', 'students'];
  }
  if (screen === 'ms-general-config') {
    return ['mappings', 'subjects', 'feeConfig'];
  }
  if (screen.startsWith('ms-')) {
    return ['mappings', 'subjects'];
  }
  if (screen === 'stu-promo-merit') {
    return ['students', 'examSetup'];
  }
  if (screen.startsWith('stu-') || screen.startsWith('att-')) {
    return ['students'];
  }
  if (
    screen === 'hr-staff' ||
    screen === 'hr-enrollment-form' ||
    screen === 'hr-assign' ||
    screen === 'hr-subject-teacher' ||
    screen === 'hr-class-teacher'
  ) {
    return ['subjects', 'staff', 'hrAssignments'];
  }
  if (
    screen === 'hr-settings' ||
    screen === 'hr-excel-form' ||
    screen === 'hr-profile' ||
    screen === 'hr-status' ||
    screen === 'hr-account-mapping' ||
    screen === 'hr-assigned-subjects' ||
    screen === 'hr-teacher-list'
  ) {
    return ['staff', 'hrAssignments'];
  }
  if (screen.startsWith('hr-')) {
    return ['staff'];
  }
  if (
    screen === 'exam-setup' ||
    screen === 'ct-create' ||
    screen === 'sem-exam-create' ||
    screen === 'sem-exam-grade'
  ) {
    return ['examSetup'];
  }
  if (
    screen === 'exam-reports' ||
    screen === 'ct-tabulation' ||
    screen === 'ct-marksheet-section' ||
    screen === 'sem-rep-tabulation' ||
    screen === 'sem-rep-marksheet'
  ) {
    return ['examSetup', 'mappings', 'students'];
  }
  if (
    screen.startsWith('exam-') ||
    screen.startsWith('ct-') ||
    screen.startsWith('sem-') ||
    screen.startsWith('comb-')
  ) {
    return ['examSetup', 'subjects', 'mappings', 'students'];
  }
  if (screen.startsWith('op-')) {
    return ['feeConfig'];
  }
  if (
    screen === 'fee-amount-setup' ||
    screen === 'fee-date-setup' ||
    screen === 'fee-remove-head' ||
    screen === 'fee-remove-subhead' ||
    screen === 'fee-rep-ratio' ||
    screen === 'fee-rep-headwise' ||
    screen === 'fee-rep-remove' ||
    screen === 'fee-rep-online'
  ) {
    return ['feeConfig', 'mappings'];
  }
  if (screen.startsWith('fee-')) {
    return ['feeConfig', 'mappings', 'students'];
  }
  if (screen.startsWith('acc-')) {
    return ['accountsSetup'];
  }
  if (screen === 'routine-manage' || screen.startsWith('rt-create-')) {
    return ['subjects', 'examSetup', 'routineConfig', 'layoutConfig', 'staff', 'students'];
  }
  if (screen === 'layout-cards' || screen.startsWith('ly-template-') || screen === 'ly-student-id' || screen === 'ly-admit-card' || screen === 'ly-tc' || screen === 'ly-testimonial') {
    return ['subjects', 'examSetup', 'routineConfig', 'layoutConfig', 'staff', 'students'];
  }
  if (screen === 'rt-rep-hr' || screen === 'ly-hr-id') {
    return ['examSetup', 'routineConfig', 'layoutConfig', 'smsConfig', 'staff'];
  }
  if (
    screen === 'msg-tpl-general' ||
    screen === 'msg-tpl-custom' ||
    screen === 'msg-phonebook' ||
    screen === 'msg-purchase-sms' ||
    screen === 'msg-rep-sent' ||
    screen === 'msg-rep-purchase'
  ) {
    return ['examSetup', 'routineConfig', 'layoutConfig', 'smsConfig'];
  }
  if (screen.startsWith('rt-') || screen.startsWith('ly-')) {
    return ['examSetup', 'routineConfig', 'layoutConfig', 'smsConfig', 'staff', 'students'];
  }
  if (screen === 'msg-send-person') {
    return ['smsConfig', 'admissionConfig'];
  }
  if (screen === 'msg-sms' || screen.startsWith('msg-')) {
    return ['smsConfig', 'admissionConfig', 'students', 'staff'];
  }
  if (screen === 'adm-online' || screen === 'adm-config' || screen === 'adm-admit-student') {
    return ['smsConfig', 'admissionConfig'];
  }
  if (screen === 'um-auto-enroll') {
    return ['subjects', 'admissionConfig', 'staff'];
  }
  if (screen === 'help-support' || screen === 'help-token') {
    return ['subjects', 'admissionConfig'];
  }
  if (screen === 'help-billing') {
    return ['subjects', 'admissionConfig', 'students'];
  }
  if (screen.startsWith('adm-')) {
    return ['subjects', 'admissionConfig'];
  }
  return [];
};

export const PortalWorkspace: React.FC<PortalWorkspaceProps> = ({
  institute,
  currentUid,
  currentEmail,
  currentDisplayName,
  currentRole,
  isSupportMode,
  onExitSupportMode,
  onSignOut,
  onInstitutePatched,
}) => {
  const { tx } = useLanguage();
  const [activeScreen, setActiveScreen] = useState<ScreenId>(() => {
    const fromUrl = parseScreenFromLocation();
    if (fromUrl !== 'home') return fromUrl;
    const saved = loadLastScreen(institute.id);
    if (saved && KNOWN_SCREEN_IDS.has(saved)) {
      return saved as ScreenId;
    }
    return 'home';
  });
  const [comingSoonLabel, setComingSoonLabel] = useState<{ label: string; phase?: string }>({
    label: '',
  });
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState<boolean>(() => {
    try {
      const stored = window.localStorage.getItem('ip_desktop_sidebar_open_v1');
      if (stored === '0') return false;
      if (stored === '1') return true;
    } catch {
      // Ignore storage errors
    }
    return true;
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('ip_desktop_sidebar_open_v1', desktopSidebarOpen ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, [desktopSidebarOpen]);
  const [menuSearch, setMenuSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [readNotifIds, setReadNotifIds] = useState<string[]>([]);
  const headerActionsRef = useRef<HTMLDivElement | null>(null);
  const activeScreenRef = useRef<ScreenId>(activeScreen);
  activeScreenRef.current = activeScreen;
  useEffect(() => {
    saveLastScreen(institute.id, activeScreen);
  }, [institute.id, activeScreen]);
  const isSupportModeRef = useRef<boolean>(isSupportMode);
  isSupportModeRef.current = isSupportMode;
  const overlayPushedRef = useRef<boolean>(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  const [loadingConfigs, setLoadingConfigs] = useState(true);
  const [loadingScreenData, setLoadingScreenData] = useState(false);
  const [dashboardRefreshToken, setDashboardRefreshToken] = useState(0);
  const [loadedResources, setLoadedResources] = useState<Partial<Record<WorkspaceResourceKey, boolean>>>({});
  const loadedResourcesRef = useRef<Partial<Record<WorkspaceResourceKey, boolean>>>({});
  const inflightResourcesRef = useRef<Partial<Record<WorkspaceResourceKey, Promise<void>>>>({});
  const permSnapshotRef = useRef<RolePermissionsPayload>(DEFAULT_ROLE_PERMISSIONS);
  const [configError, setConfigError] = useState<string | null>(null);
  const [masterConfig, setMasterConfig] = useState<AcademicMasterPayload | null>(null);
  const [mappingsConfig, setMappingsConfig] = useState<ClassMappingsPayload | null>(null);
  const [subjectsConfig, setSubjectsConfig] = useState<SubjectsPayload | null>(null);
  const [calendarConfig, setCalendarConfig] = useState<CalendarPayload | null>(null);
  const [examSetup, setExamSetup] = useState<ExamSetupPayload | null>(null);
  const [feeConfig, setFeeConfig] = useState<FeeConfigPayload | null>(null);
  const [accountsSetup, setAccountsSetup] = useState<AccountsSetupPayload | null>(null);
  const [routineConfig, setRoutineConfig] = useState<RoutineConfigPayload | null>(null);
  const [layoutConfig, setLayoutConfig] = useState<LayoutConfigPayload | null>(null);
  const [smsConfig, setSmsConfig] = useState<SmsConfigPayload | null>(null);
  const [admissionConfig, setAdmissionConfig] = useState<AdmissionConfigPayload | null>(null);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [todayAttendance, setTodayAttendance] = useState<AttendanceDailyTotal | null>(null);
  const [staff, setStaff] = useState<StaffMemberRecord[]>([]);
  const [hrAssignments, setHrAssignments] = useState<HrAssignmentsPayload>({
    classTeachers: [],
    subjectTeachers: [],
  });
  const [rolePermissions, setRolePermissions] = useState<RolePermissionsPayload>(
    DEFAULT_ROLE_PERMISSIONS
  );

  const [members, setMembers] = useState<InstituteMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);

  const isSuspendedBlocked = institute.status === 'suspended' && !isSupportMode;
  const isAdminOrSupport = isSupportMode || currentRole === 'superadmin' || currentRole === 'admin';

  const getTodayStr = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
  };

  const resolvePermFrom = useCallback(
    (perms: RolePermissionsPayload, key: PermissionModuleKey): PermissionLevel => {
      if (isAdminOrSupport) return 'edit';
      return perms.matrix[currentRole as 'teacher' | 'accountant' | 'staff']?.[key] || 'none';
    },
    [isAdminOrSupport, currentRole]
  );

  const getModulePerm = useCallback(
    (key: PermissionModuleKey): PermissionLevel => resolvePermFrom(rolePermissions, key),
    [resolvePermFrom, rolePermissions]
  );

  const fetchSingleResource = useCallback(
    (key: WorkspaceResourceKey, perms: RolePermissionsPayload, force = false): Promise<void> => {
      if (!force && loadedResourcesRef.current[key]) {
        return Promise.resolve();
      }
      const existing = inflightResourcesRef.current[key];
      if (!force && existing) {
        return existing;
      }

      const canReadStudents =
        resolvePermFrom(perms, 'students') !== 'none' ||
        resolvePermFrom(perms, 'attendance') !== 'none' ||
        resolvePermFrom(perms, 'exams') !== 'none' ||
        resolvePermFrom(perms, 'fees') !== 'none' ||
        resolvePermFrom(perms, 'settings') !== 'none';
      const canReadAtt = resolvePermFrom(perms, 'attendance') !== 'none';
      const todayStr = getTodayStr();

      const task = (async () => {
        switch (key) {
          case 'mappings': {
            const val = await getAcademicConfig<ClassMappingsPayload>(institute.id, 'mappings');
            setMappingsConfig(val);
            break;
          }
          case 'subjects': {
            const val = await getAcademicConfig<SubjectsPayload>(institute.id, 'subjects');
            setSubjectsConfig(val);
            break;
          }
          case 'staff': {
            const val = await getHrDirectory(institute.id);
            setStaff(val.staff);
            break;
          }
          case 'hrAssignments': {
            const val = await getHrAssignments(institute.id);
            setHrAssignments(val);
            break;
          }
          case 'examSetup': {
            const val = await getExamSetup(institute.id, institute.instituteType);
            setExamSetup(val);
            break;
          }
          case 'feeConfig': {
            const val = await getFeeConfig(institute.id, institute.instituteType);
            setFeeConfig(val);
            break;
          }
          case 'accountsSetup': {
            const val = await getAccountsSetup(institute.id);
            setAccountsSetup(val);
            break;
          }
          case 'routineConfig': {
            const val = await getRoutineConfig(institute.id);
            setRoutineConfig(val);
            break;
          }
          case 'layoutConfig': {
            const val = await getLayoutConfig(institute.id);
            setLayoutConfig(val);
            break;
          }
          case 'smsConfig': {
            const val = await getSmsConfig(institute.id);
            setSmsConfig(val);
            break;
          }
          case 'admissionConfig': {
            const val = await getAdmissionConfig(institute.id, institute.instituteType);
            setAdmissionConfig(val);
            break;
          }
          case 'students': {
            const val = canReadStudents
              ? await loadAllStudents(institute.id)
              : { students: [] as StudentRecord[], index: { registries: [] } };
            setStudents(val.students);
            break;
          }
          case 'todayAttendance': {
            const val = canReadAtt
              ? await getAttendanceMonthSummary(institute.id, makeMonthId(todayStr))
              : null;
            setTodayAttendance(val?.dailyTotals?.[todayStr] || null);
            break;
          }
        }
        loadedResourcesRef.current = { ...loadedResourcesRef.current, [key]: true };
        setLoadedResources((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
      })().finally(() => {
        delete inflightResourcesRef.current[key];
      });

      inflightResourcesRef.current[key] = task;
      return task;
    },
    [institute.id, institute.instituteType, resolvePermFrom]
  );

  const ensureResourcesForScreen = useCallback(
    async (screen: ScreenId, perms: RolePermissionsPayload, force = false) => {
      const required = getRequiredResourcesForScreen(screen);
      const missing = force ? required : required.filter((k) => !loadedResourcesRef.current[k]);
      if (missing.length === 0) return;
      setLoadingScreenData(true);
      try {
        await Promise.all(missing.map((k) => fetchSingleResource(k, perms, force)));
      } finally {
        setLoadingScreenData(false);
      }
    },
    [fetchSingleResource]
  );

  const loadWorkspaceData = useCallback(
    async (isManualRefresh = false) => {
      if (isSuspendedBlocked) {
        setLoadingConfigs(false);
        setLoadingScreenData(false);
        return;
      }
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoadingConfigs(true);
        loadedResourcesRef.current = {};
        inflightResourcesRef.current = {};
        setLoadedResources({});
      }
      setConfigError(null);
      try {
        // Stage 1: Minimal core docs to paint Home + Sidebar immediately
        const [m, cal, perms] = await Promise.all([
          getAcademicConfig<AcademicMasterPayload>(institute.id, 'master'),
          getAcademicConfig<CalendarPayload>(institute.id, 'calendar'),
          getRolePermissions(institute.id),
        ]);

        permSnapshotRef.current = perms;
        setMasterConfig(m);
        setCalendarConfig(cal);
        setRolePermissions(perms);
        if (!isManualRefresh) {
          setLoadingConfigs(false);
        }

        if (isManualRefresh) {
          const toRefresh = Array.from(
            new Set<WorkspaceResourceKey>([
              ...(Object.keys(loadedResourcesRef.current) as WorkspaceResourceKey[]),
              ...getRequiredResourcesForScreen(activeScreenRef.current),
            ])
          );
          if (toRefresh.length > 0) {
            await Promise.all(toRefresh.map((k) => fetchSingleResource(k, perms, true)));
          }
          setDashboardRefreshToken((t) => t + 1);
        } else {
          await ensureResourcesForScreen(activeScreenRef.current, perms, false);
        }
      } catch (err) {
        setConfigError(err instanceof Error ? err.message : 'Unable to load institute configuration.');
      } finally {
        setLoadingConfigs(false);
        setLoadingScreenData(false);
        setRefreshing(false);
      }
    },
    [
      institute.id,
      isSuspendedBlocked,
      fetchSingleResource,
      ensureResourcesForScreen,
    ]
  );

  useEffect(() => {
    void loadWorkspaceData(false);
  }, [loadWorkspaceData]);

  // Fetch only the resources needed by the newly selected screen
  useEffect(() => {
    if (loadingConfigs || isSuspendedBlocked) return;
    setConfigError(null);
    void ensureResourcesForScreen(activeScreen, permSnapshotRef.current, false).catch((err) => {
      setConfigError(err instanceof Error ? err.message : 'Unable to load screen data.');
    });
  }, [activeScreen, loadingConfigs, isSuspendedBlocked, ensureResourcesForScreen]);

  // Gently pre-warm lightweight header badges (attendance alert + avatar) after initial screen paints
  useEffect(() => {
    if (loadingConfigs || isSuspendedBlocked) return;
    const timer = window.setTimeout(() => {
      const perms = permSnapshotRef.current;
      void fetchSingleResource('todayAttendance', perms).catch(() => undefined);
      void fetchSingleResource('staff', perms).catch(() => undefined);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [loadingConfigs, isSuspendedBlocked, fetchSingleResource]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        headerActionsRef.current &&
        !headerActionsRef.current.contains(event.target as Node)
      ) {
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const loadMembers = useCallback(async () => {
    if (isSuspendedBlocked || !isAdminOrSupport) return;
    setLoadingMembers(true);
    try {
      const list = await listInstituteMembers(institute.id);
      setMembers(list);
    } catch {
      setMembers([]);
    } finally {
      setLoadingMembers(false);
    }
  }, [institute.id, isSuspendedBlocked, isAdminOrSupport]);

  useEffect(() => {
    if (
      activeScreen === 'portal-users' ||
      activeScreen.startsWith('um-') ||
      activeScreen === 'acc-tx-user'
    ) {
      void loadMembers();
    }
  }, [activeScreen, loadMembers]);

  const handleStudentsUpdated = (nextStudents: StudentRecord[], nextStats: InstituteStats) => {
    setStudents(nextStudents);
    onInstitutePatched({ stats: nextStats });
  };

  const handleStaffUpdated = (nextStaff: StaffMemberRecord[], nextStats: InstituteStats) => {
    setStaff(nextStaff);
    onInstitutePatched({ stats: nextStats });
  };

  const handleAttendanceSaved = async (savedDate: string) => {
    const todayStr = getTodayStr();
    if (savedDate === todayStr) {
      const attSum = await getAttendanceMonthSummary(institute.id, makeMonthId(todayStr));
      setTodayAttendance(attSum?.dailyTotals?.[todayStr] || null);
    }
  };

  const handleExamSetupUpdated = (nextSetup: ExamSetupPayload, nextStats: InstituteStats) => {
    setExamSetup(nextSetup);
    onInstitutePatched({ stats: nextStats });
  };

  const handleFeeConfigUpdated = (nextCfg: FeeConfigPayload, nextStats: InstituteStats) => {
    setFeeConfig(nextCfg);
    onInstitutePatched({ stats: nextStats });
  };

  const toggleGroup = (id: string, siblingIds: string[] = []) => {
    setExpandedGroups((prev) => {
      const willOpen = !prev[id];
      const next = { ...prev };
      if (willOpen && siblingIds.length > 0) {
        for (const sibId of siblingIds) {
          if (sibId !== id) next[sibId] = false;
        }
      }
      next[id] = willOpen;
      return next;
    });
  };

  const canViewScreen = useCallback(
    (screen: ScreenId): boolean => {
      if (
        screen === 'home' ||
        screen === 'dashboard' ||
        screen === 'view-profile' ||
        screen === 'help-subscription' ||
        screen === 'coming-soon'
      ) {
        return true;
      }
      if (screen === 'portal-users' || screen.startsWith('um-')) return isAdminOrSupport;
      if (screen.startsWith('ms-')) return getModulePerm('settings') !== 'none';
      if (screen.startsWith('stu-')) return getModulePerm('students') !== 'none';
      if (screen.startsWith('att-')) return getModulePerm('attendance') !== 'none';
      if (screen === 'hr-payroll') return getModulePerm('payroll') !== 'none';
      if (screen.startsWith('hr-')) return getModulePerm('hr') !== 'none';
      if (
        screen.startsWith('exam-') ||
        screen.startsWith('ct-') ||
        screen.startsWith('sem-') ||
        screen.startsWith('comb-')
      ) {
        return getModulePerm('exams') !== 'none';
      }
      if (screen.startsWith('fee-') || screen.startsWith('op-')) {
        return getModulePerm('fees') !== 'none';
      }
      if (screen.startsWith('acc-')) return getModulePerm('accounts') !== 'none';
      if (screen === 'routine-manage' || screen.startsWith('rt-')) {
        return isAdminOrSupport || getModulePerm('exams') !== 'none' || getModulePerm('settings') !== 'none';
      }
      if (
        screen === 'layout-cards' ||
        screen.startsWith('ly-') ||
        screen === 'msg-sms' ||
        screen.startsWith('msg-') ||
        screen === 'adm-online' ||
        screen.startsWith('adm-')
      ) {
        return isAdminOrSupport || getModulePerm('students') !== 'none';
      }
      return true;
    },
    [getModulePerm, isAdminOrSupport]
  );

  const canViewScreenRef = useRef(canViewScreen);
  canViewScreenRef.current = canViewScreen;

  const buildHistoryState = useCallback(
    (screen: ScreenId, extra?: { portalOverlay?: boolean }) => ({
      portalScreen: screen,
      ...(isSupportModeRef.current ? { supportMode: true, instituteId: institute.id } : {}),
      ...(extra?.portalOverlay ? { portalOverlay: true } : {}),
    }),
    [institute.id]
  );

  const navigateToScreen = useCallback(
    (next: ScreenId, options?: { replace?: boolean }) => {
      const changed = activeScreenRef.current !== next;
      setActiveScreen(next);
      setSidebarOpen(false);
      setNotifOpen(false);
      setProfileOpen(false);
      setChangePasswordOpen(false);
      if (typeof window !== 'undefined') {
        const targetUrl = buildScreenUrl(next);
        const state = buildHistoryState(next);
        const replacingOverlay = Boolean(window.history.state?.portalOverlay);
        overlayPushedRef.current = false;
        if (options?.replace || replacingOverlay) {
          window.history.replaceState(state, '', targetUrl);
        } else if (changed || window.location.search.includes('screen=') !== (next !== 'home')) {
          window.history.pushState(state, '', targetUrl);
        }
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    [buildHistoryState]
  );

  const closeOverlaysWithHistory = useCallback(() => {
    setSidebarOpen(false);
    setChangePasswordOpen(false);
    setNotifOpen(false);
    setProfileOpen(false);
    if (typeof window !== 'undefined' && overlayPushedRef.current && window.history.state?.portalOverlay) {
      overlayPushedRef.current = false;
      window.history.back();
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.history.replaceState(
      buildHistoryState(activeScreenRef.current),
      '',
      buildScreenUrl(activeScreenRef.current)
    );
    const handlePopState = (event: PopStateEvent) => {
      overlayPushedRef.current = Boolean(event.state?.portalOverlay);
      if (!event.state?.portalOverlay) {
        setSidebarOpen(false);
        setChangePasswordOpen(false);
        setNotifOpen(false);
        setProfileOpen(false);
      }
      const stateScreen = event.state?.portalScreen as string | undefined;
      const fromUrl = parseScreenFromLocation();
      const candidate: ScreenId =
        stateScreen && KNOWN_SCREEN_IDS.has(stateScreen) ? (stateScreen as ScreenId) : fromUrl;
      const resolved: ScreenId = canViewScreenRef.current(candidate) ? candidate : 'home';
      const screenChanged = activeScreenRef.current !== resolved;
      setActiveScreen(resolved);
      if (screenChanged) {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [buildHistoryState]);

  const hasModalOverlay = sidebarOpen || changePasswordOpen;
  useEffect(() => {
    if (typeof window === 'undefined' || !hasModalOverlay) return;
    if (!window.history.state?.portalOverlay) {
      overlayPushedRef.current = true;
      window.history.pushState(
        buildHistoryState(activeScreenRef.current, { portalOverlay: true }),
        '',
        buildScreenUrl(activeScreenRef.current)
      );
    }
  }, [hasModalOverlay, buildHistoryState]);

  useEffect(() => {
    if (!loadingConfigs && activeScreen !== 'home' && !canViewScreen(activeScreen)) {
      navigateToScreen('home', { replace: true });
    }
  }, [loadingConfigs, activeScreen, canViewScreen, navigateToScreen]);

  const handleSelectNav = (screen: ScreenId, label: string, phase?: string) => {
    navigateToScreen(screen);
    if (screen === 'coming-soon') {
      setComingSoonLabel({ label, phase });
    }
    setSidebarOpen(false);
  };

  const handleExitSupportClean = () => {
    clearLastScreen(institute.id);
    saveSupportInstituteId(null);
    clearScreenQueryParam();
    onExitSupportMode();
  };

  const handleSignOutClean = async () => {
    clearScreenQueryParam();
    await onSignOut();
  };

  const portalNotifications = useMemo(() => {
    const items: Array<{ id: string; title: string; detail: string; screen: ScreenId }> = [];
    const todayStr = getTodayStr();
    const todayMs = new Date(`${todayStr}T00:00:00`).getTime();

    if (calendarConfig?.holidays) {
      const upcoming = calendarConfig.holidays
        .filter((h) => {
          const diffDays = Math.ceil((new Date(`${h.date}T00:00:00`).getTime() - todayMs) / 86400000);
          return diffDays >= 0 && diffDays <= 14;
        })
        .slice(0, 2);
      for (const h of upcoming) {
        items.push({
          id: `hol-${h.id}`,
          title: h.title,
          detail: tx(
            `${h.type} scheduled on ${h.date}`,
            `${h.date} তারিখে নির্ধারিত`
          ),
          screen: 'home',
        });
      }
    }

    if (institute.stats.activeStudents > 0 && (!todayAttendance || todayAttendance.totalMarked === 0)) {
      items.push({
        id: `att-${todayStr}`,
        title: tx("Today's Attendance Pending", 'আজকের হাজিরা এখনো নেওয়া হয়নি'),
        detail: tx(
          `${institute.stats.activeStudents} active students have not been marked today.`,
          `আজ ${institute.stats.activeStudents} জন সক্রিয় শিক্ষার্থীর হাজিরা নেওয়া হয়নি।`
        ),
        screen: 'att-take',
      });
    }

    if (institute.smsBalanceMasking + institute.smsBalanceNonMasking < 50) {
      items.push({
        id: 'sms-low',
        title: tx('Low SMS Balance', 'এসএমএস ব্যালেন্স কম'),
        detail: tx(
          `Masking: ${institute.smsBalanceMasking} · Non-masking: ${institute.smsBalanceNonMasking}`,
          `মাস্কিং: ${institute.smsBalanceMasking} · নন-মাস্কিং: ${institute.smsBalanceNonMasking}`
        ),
        screen: 'msg-sms',
      });
    }

    if (admissionConfig?.admissionOpen) {
      items.push({
        id: 'adm-open',
        title: tx('Online Admission Open', 'অনলাইন ভর্তি চালু রয়েছে'),
        detail: tx(
          `Active intake for session ${admissionConfig.academicYear}`,
          `শিক্ষাবর্ষ ${admissionConfig.academicYear}-এর আবেদন চলছে`
        ),
        screen: 'adm-online',
      });
    }

    if (institute.subscriptionExpiresAt) {
      const daysLeft = Math.ceil(
        (new Date(`${institute.subscriptionExpiresAt}T00:00:00`).getTime() - todayMs) / 86400000
      );
      if (Number.isFinite(daysLeft) && daysLeft <= 30) {
        items.push({
          id: 'sub-expiry',
          title:
            daysLeft < 0
              ? tx('Subscription Expired', 'সাবস্ক্রিপশনের মেয়াদ শেষ')
              : tx(`Plan Renews in ${daysLeft} Days`, `${daysLeft} দিনের মধ্যে মেয়াদ শেষ হবে`),
          detail: tx(
            `${institute.planName} · Valid until ${institute.subscriptionExpiresAt}`,
            `${institute.planName} · মেয়াদ ${institute.subscriptionExpiresAt}`
          ),
          screen: 'help-subscription',
        });
      }
    }

    return items.filter((item) => canViewScreen(item.screen));
  }, [
    admissionConfig,
    calendarConfig,
    institute.planName,
    institute.smsBalanceMasking,
    institute.smsBalanceNonMasking,
    institute.stats.activeStudents,
    institute.subscriptionExpiresAt,
    todayAttendance,
    tx,
  ]);

  const unreadNotifCount = portalNotifications.filter((n) => !readNotifIds.includes(n.id)).length;
  const matchedHrStaff = useMemo(() => {
    const cleanEmail = currentEmail.trim().toLowerCase();
    if (cleanEmail) {
      const byEmail = staff.find((s) => s.email && s.email.trim().toLowerCase() === cleanEmail);
      if (byEmail) return byEmail;
    }
    if (currentRole === 'admin' || currentRole === 'superadmin' || isSupportMode) {
      const headSet = new Set(['principal', 'headmaster', 'head teacher', 'muhtamim', 'acting principal']);
      const byHeadRole = staff.find((s) => headSet.has(s.designation.trim().toLowerCase()));
      if (byHeadRole) return byHeadRole;
      const targetName = (currentDisplayName || institute.principalName || '').trim().toLowerCase();
      if (targetName) {
        return staff.find((s) => s.name.trim().toLowerCase() === targetName) || null;
      }
    }
    return null;
  }, [staff, currentEmail, currentRole, isSupportMode, currentDisplayName, institute.principalName]);

  const resolvedDisplayName =
    matchedHrStaff?.name ||
    currentDisplayName ||
    (isSupportMode ? tx('Super Admin', 'সুপার অ্যাডমিন') : institute.principalName || institute.name);
  const resolvedProfilePhotoUrl =
    matchedHrStaff?.photoDataUrl ||
    (currentRole === 'admin' || currentRole === 'superadmin' || isSupportMode
      ? institute.principalPhotoUrl
      : '') ||
    '';
  const resolvedInitials =
    resolvedDisplayName
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0])
      .join('')
      .toUpperCase() || institute.logoInitials;

  if (isSuspendedBlocked) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-7 text-center shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto mb-4">
            <Ban className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-slate-900">
            {tx('Portal Access Suspended', 'পোর্টাল অ্যাক্সেস স্থগিত রয়েছে')}
          </h1>
          <p className="text-sm text-slate-600 mt-2 leading-relaxed">
            {tx(
              `Access for ${institute.name} (Code: ${institute.code}) is currently paused. Please contact your software administrator to renew or reactivate your subscription.`,
              `${institute.name} (কোড: ${institute.code})-এর পোর্টাল অ্যাক্সেস সাময়িকভাবে বন্ধ রয়েছে। পুনরায় চালু করতে আপনার সফটওয়্যার অ্যাডমিনের সাথে যোগাযোগ করুন।`
            )}
          </p>
          <div className="mt-5 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
            {tx('Plan:', 'প্যাকেজ:')} <strong>{institute.planName}</strong> ·{' '}
            {tx('Expiry:', 'মেয়াদ:')}{' '}
            <span className="font-mono-num">{institute.subscriptionExpiresAt}</span>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOutClean()}
            className="mt-6 w-full py-2.5 px-4 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors"
          >
            {tx('Sign Out', 'লগআউট করুন')}
          </button>
        </div>
      </div>
    );
  }

  const screenTitleMap: Record<ScreenId, string> = {
    home: tx('Home', 'হোম'),
    dashboard: tx('Dashboard', 'ড্যাশবোর্ড'),
    'ms-class-mapping': tx(
      'Master Settings / Class Setup / Mapping',
      'মাস্টার সেটিংস / শ্রেণি সেটআপ / ম্যাপিং'
    ),
    'ms-subjects': tx(
      'Master Settings / Subject Setup / Subjects',
      'মাস্টার সেটিংস / বিষয় সেটআপ / বিষয়সমূহ'
    ),
    'ms-subject-configure': tx(
      'Master Settings / Subject Setup / Configure',
      'মাস্টার সেটিংস / বিষয় সেটআপ / কনফিগার'
    ),
    'ms-fourth-subject-assign': tx(
      'Master Settings / Subject Setup / 4th Subject / Assign',
      'মাস্টার সেটিংস / বিষয় সেটআপ / ৪র্থ বিষয় / নির্ধারণ'
    ),
    'ms-irregular-assign': tx(
      'Master Settings / Subject Setup / Irregular Subject Assign / Assign',
      'মাস্টার সেটিংস / বিষয় সেটআপ / অনিয়মিত বিষয় / নির্ধারণ'
    ),
    'ms-irregular-update': tx(
      'Master Settings / Subject Setup / Irregular Subject Assign / Update',
      'মাস্টার সেটিংস / বিষয় সেটআপ / অনিয়মিত বিষয় / আপডেট'
    ),
    'ms-academic-calendar': tx('Master Settings / Academic Calendar', 'মাস্টার সেটিংস / একাডেমিক ক্যালেন্ডার'),
    'ms-institute-profile': tx(
      'Master Settings / Institute Setup / Basic Setup',
      'মাস্টার সেটিংস / প্রতিষ্ঠান সেটআপ / বেসিক সেটআপ'
    ),
    'ms-startup': tx(
      'Master Settings / Institute Setup / Startup',
      'মাস্টার সেটিংস / প্রতিষ্ঠান সেটআপ / স্টার্টআপ'
    ),
    'ms-general-config': tx(
      'Master Settings / General Configuration',
      'মাস্টার সেটিংস / সাধারণ কনফিগারেশন'
    ),
    'stu-enrollment': tx('Student Info / Registration / Enrollment Form', 'শিক্ষার্থী তথ্য / নিবন্ধন / ভর্তি ফরম'),
    'stu-excel': tx('Student Info / Registration / Excel Form', 'শিক্ষার্থী তথ্য / নিবন্ধন / এক্সেল ফরম'),
    'stu-update-basic': tx('Student Info / Update / Basic Info', 'শিক্ষার্থী তথ্য / আপডেট / মৌলিক তথ্য'),
    'stu-update-academic': tx('Student Info / Update / Academic Info', 'শিক্ষার্থী তথ্য / আপডেট / একাডেমিক তথ্য'),
    'stu-update-id': tx('Student Info / Update / Student ID', 'শিক্ষার্থী তথ্য / আপডেট / শিক্ষার্থী আইডি'),
    'stu-update-other': tx('Student Info / Update / Other Info', 'শিক্ষার্থী তথ্য / আপডেট / অন্যান্য তথ্য'),
    'stu-update-status': tx('Student Info / Update / Status', 'শিক্ষার্থী তথ্য / আপডেট / স্ট্যাটাস'),
    'stu-promo-merit': tx('Student Info / Promotion / With Merit', 'শিক্ষার্থী তথ্য / শ্রেণি উত্তীর্ণ / মেধাক্রম সহ'),
    'stu-promo-without': tx('Student Info / Promotion / Without Merit', 'শিক্ষার্থী তথ্য / শ্রেণি উত্তীর্ণ / মেধাক্রম ছাড়া'),
    'stu-promo-pushback': tx('Student Info / Promotion / Promotion Pushback', 'শিক্ষার্থী তথ্য / শ্রেণি উত্তীর্ণ / প্রমোশন পুশব্যাক'),
    'stu-rep-total': tx('Student Info / Report / Summary / Total Student', 'শিক্ষার্থী তথ্য / রিপোর্ট / সারসংক্ষেপ / মোট শিক্ষার্থী'),
    'stu-rep-gender': tx('Student Info / Report / Summary / Gender Info', 'শিক্ষার্থী তথ্য / রিপোর্ট / সারসংক্ষেপ / লিঙ্গভিত্তিক'),
    'stu-rep-religion': tx('Student Info / Report / Summary / Religion Info', 'শিক্ষার্থী তথ্য / রিপোর্ট / সারসংক্ষেপ / ধর্মভিত্তিক'),
    'stu-rep-list': tx('Student Info / Report / Details / Student List', 'শিক্ষার্থী তথ্য / রিপোর্ট / বিস্তারিত / শিক্ষার্থীর তালিকা'),
    'stu-directory': tx('Student Info / Directory & Summary', 'শিক্ষার্থী তথ্য / তালিকা ও সারসংক্ষেপ'),
    'stu-promotion': tx('Student Info / Promotion / Without Merit', 'শিক্ষার্থী তথ্য / শ্রেণি উত্তীর্ণ'),
    'att-time-day': tx('Student Attendance / Settings / Attendance Time Setup / Day Wise', 'শিক্ষার্থী হাজিরা / সেটিংস / সময়সূচি / দৈনিক'),
    'att-id-map': tx('Student Attendance / Settings / ID Mapping', 'শিক্ষার্থী হাজিরা / সেটিংস / আইডি ম্যাপিং'),
    'att-take': tx('Student Attendance / Take Attendance / Day Wise', 'শিক্ষার্থী হাজিরা / হাজিরা নিন / দৈনিক'),
    'att-take-exam': tx('Student Attendance / Take Attendance / Exam Attendance', 'শিক্ষার্থী হাজিরা / হাজিরা নিন / পরীক্ষার হাজিরা'),
    'att-leave-type': tx('Student Attendance / Leave Manage / Leave Type', 'শিক্ষার্থী হাজিরা / ছুটি ব্যবস্থাপনা / ছুটির ধরন'),
    'att-leave': tx('Student Attendance / Leave Manage / Leave Manage', 'শিক্ষার্থী হাজিরা / ছুটি ব্যবস্থাপনা / ছুটি ব্যবস্থাপনা'),
    'att-blank-daily': tx('Student Attendance / Report / Blank Sheets / Attendance blank sheet', 'শিক্ষার্থী হাজিরা / রিপোর্ট / খালি শিট / দৈনিক হাজিরা শিট'),
    'att-blank-exam': tx('Student Attendance / Report / Blank Sheets / Exam attendance blank sheet', 'শিক্ষার্থী হাজিরা / রিপোর্ট / খালি শিট / পরীক্ষার হাজিরা শিট'),
    'att-rep-student': tx('Student Attendance / Report / Details Info. / Student Wise', 'শিক্ষার্থী হাজিরা / রিপোর্ট / বিস্তারিত / শিক্ষার্থীভিত্তিক'),
    'att-rep-section': tx('Student Attendance / Report / Details Info. / Section Wise', 'শিক্ষার্থী হাজিরা / রিপোর্ট / বিস্তারিত / শাখাভিত্তিক'),
    'att-rep-sheet': tx('Student Attendance / Report / Details Info. / Attendance Sheet', 'শিক্ষার্থী হাজিরা / রিপোর্ট / বিস্তারিত / হাজিরা শিট'),
    'att-rep-leave': tx('Student Attendance / Report / Details Info. / Leave Info.', 'শিক্ষার্থী হাজিরা / রিপোর্ট / বিস্তারিত / ছুটির তথ্য'),
    'att-device-log': tx('Student Attendance / Report / Device Report / Device Data Log', 'শিক্ষার্থী হাজিরা / রিপোর্ট / ডিভাইস রিপোর্ট / ডিভাইস ডেটা লগ'),
    'att-reports': tx('Student Attendance / Monthly Reports', 'শিক্ষার্থী হাজিরা / মাসিক রিপোর্ট'),
    'hr-staff': tx('Human Resource / Registration / Enrollment Form', 'শিক্ষক ও স্টাফ / নিবন্ধন / নিয়োগ ফর্ম'),
    'hr-enrollment-form': tx('Human Resource / Registration / Enrollment Form', 'শিক্ষক ও স্টাফ / নিবন্ধন / নিয়োগ ফর্ম'),
    'hr-excel-form': tx('Human Resource / Registration / Excel Form', 'শিক্ষক ও স্টাফ / নিবন্ধন / এক্সেল ফর্ম'),
    'hr-settings': tx('Human Resource / Settings', 'শিক্ষক ও স্টাফ / সেটিংস'),
    'hr-profile': tx('Human Resource / Update / HR Profile', 'শিক্ষক ও স্টাফ / আপডেট / HR প্রোফাইল'),
    'hr-status': tx('Human Resource / Update / Status', 'শিক্ষক ও স্টাফ / আপডেট / স্ট্যাটাস'),
    'hr-assign': tx('Human Resource / Assign / Class & Subject Teacher', 'শিক্ষক ও স্টাফ / দায়িত্ব বণ্টন / শ্রেণি ও বিষয় শিক্ষক'),
    'hr-subject-teacher': tx('Human Resource / Assign / Subject Teacher', 'শিক্ষক ও স্টাফ / দায়িত্ব বণ্টন / বিষয় শিক্ষক'),
    'hr-account-mapping': tx('Human Resource / Assign / Account Mapping', 'শিক্ষক ও স্টাফ / দায়িত্ব বণ্টন / অ্যাকাউন্ট ম্যাপিং'),
    'hr-class-teacher': tx('Human Resource / Assign / Class Teacher', 'শিক্ষক ও স্টাফ / দায়িত্ব বণ্টন / শ্রেণি শিক্ষক'),
    'hr-assigned-subjects': tx('Human Resource / Report / Assigned Subjects', 'শিক্ষক ও স্টাফ / রিপোর্ট / নির্ধারিত বিষয়সমূহ'),
    'hr-teacher-list': tx('Human Resource / Report / Teacher List', 'শিক্ষক ও স্টাফ / রিপোর্ট / শিক্ষক তালিকা'),
    'hr-payroll': tx('Human Resource / Payroll & Payslips', 'শিক্ষক ও স্টাফ / বেতন ও পে-স্লিপ'),
    'hr-att-type': tx('HR Attendance / Settings / Attendance Type', 'স্টাফ হাজিরা / সেটিংস / হাজিরার ধরন'),
    'hr-att-time-setup': tx('HR Attendance / Settings / Time Setup', 'স্টাফ হাজিরা / সেটিংস / সময় সেটআপ'),
    'hr-att-id-mapping': tx('HR Attendance / Settings / ID Mapping', 'স্টাফ হাজিরা / সেটিংস / আইডি ম্যাপিং'),
    'hr-take-attendance': tx('HR Attendance / Take Attendance', 'স্টাফ হাজিরা / হাজিরা গ্রহণ'),
    'hr-att': tx('HR Attendance / Take Attendance', 'স্টাফ হাজিরা / হাজিরা গ্রহণ'),
    'hr-leave-type': tx('HR Attendance / Leave Manage / Leave Type', 'স্টাফ হাজিরা / ছুটি ব্যবস্থাপনা / ছুটির ধরন'),
    'hr-leave-manage': tx('HR Attendance / Leave Manage / Leave Manage', 'স্টাফ হাজিরা / ছুটি ব্যবস্থাপনা / ছুটি ব্যবস্থাপনা'),
    'hr-att-record': tx('HR Attendance / Report / Details Info / Attendance record', 'স্টাফ হাজিরা / রিপোর্ট / বিস্তারিত / হাজিরা রেকর্ড'),
    'hr-leave-info': tx('HR Attendance / Report / Details Info / Leave Info', 'স্টাফ হাজিরা / রিপোর্ট / বিস্তারিত / ছুটির তথ্য'),
    'hr-device-log': tx('HR Attendance / Report / Device Report / Device Data Log', 'স্টাফ হাজিরা / রিপোর্ট / ডিভাইস রিপোর্ট / ডিভাইস ডাটা লগ'),
    'exam-setup': tx('Exam & Result / Class Test, Semester & Grading Scale', 'পরীক্ষা ও ফলাফল / পরীক্ষা ও গ্রেডিং সেটআপ'),
    'exam-marks': tx('Exam & Result / Mark Input & Processing', 'পরীক্ষা ও ফলাফল / নম্বর ইনপুট ও প্রসেস'),
    'exam-reports': tx('Exam & Result / Marksheet & Tabulation', 'পরীক্ষা ও ফলাফল / মার্কশিট ও টেবুলেশন'),
    // Class Test
    'ct-create': tx('Class Test / Setting / Create', 'ক্লাস টেস্ট / সেটিং / তৈরি'),
    'ct-assign': tx('Class Test / Setting / Assign', 'ক্লাস টেস্ট / সেটিং / অ্যাসাইন'),
    'ct-mark-section': tx('Class Test / Mark Entry / Section Wise', 'ক্লাস টেস্ট / নম্বর এন্ট্রি / শাখা ভিত্তিক'),
    'ct-list-section': tx('Class Test / Report / Mark List / Section Wise', 'ক্লাস টেস্ট / রিপোর্ট / নম্বর তালিকা / শাখা ভিত্তিক'),
    'ct-tabulation': tx('Class Test / Report / Tabulation Sheet', 'ক্লাস টেস্ট / রিপোর্ট / টেবুলেশন শীট'),
    'ct-marksheet-section': tx('Class Test / Report / Mark Sheet / Section Wise', 'ক্লাস টেস্ট / রিপোর্ট / মার্কশিট / শাখা ভিত্তিক'),
    // Semester Exam
    'sem-exam-create': tx('Semester Exam / Exam Setting / Exam Startup / Exam Create', 'সেমিস্টার পরীক্ষা / সেটিং / স্টার্টআপ / পরীক্ষা তৈরি'),
    'sem-exam-assign': tx('Semester Exam / Exam Setting / Exam Startup / Exam Assign', 'সেমিস্টার পরীক্ষা / সেটিং / স্টার্টআপ / পরীক্ষা অ্যাসাইন'),
    'sem-exam-code': tx('Semester Exam / Exam Setting / Exam Startup / Exam Code', 'সেমিস্টার পরীক্ষা / সেটিং / স্টার্টআপ / পরীক্ষা কোড'),
    'sem-exam-grade': tx('Semester Exam / Exam Setting / Exam Startup / Exam Grade', 'সেমিস্টার পরীক্ষা / সেটিং / স্টার্টআপ / পরীক্ষা গ্রেড'),
    'sem-ct-mapping': tx('Semester Exam / Exam Setting / Exam Startup / Class Test Mapping', 'সেমিস্টার পরীক্ষা / সেটিং / স্টার্টআপ / ক্লাস টেস্ট ম্যাপিং'),
    'sem-exam-configure': tx('Semester Exam / Exam Setting / Exam Configure', 'সেমিস্টার পরীক্ষা / সেটিং / পরীক্ষা কনফিগার'),
    'sem-mark-configure': tx('Semester Exam / Exam Setting / Mark Configure', 'সেমিস্টার পরীক্ষা / সেটিং / নম্বর কনফিগার'),
    'sem-add-attendance': tx('Semester Exam / Exam Setting / Additional Assessment / Attendance', 'সেমিস্টার পরীক্ষা / সেটিং / অতিরিক্ত মূল্যায়ন / হাজিরা'),
    'sem-add-cocurricular': tx('Semester Exam / Exam Setting / Additional Assessment / Co-Curricular', 'সেমিস্টার পরীক্ষা / সেটিং / অতিরিক্ত মূল্যায়ন / সহ-শিক্ষা কার্যক্রম'),
    'sem-exam-date': tx('Semester Exam / Exam Setting / Exam Date Configure', 'সেমিস্টার পরীক্ষা / সেটিং / পরীক্ষার তারিখ কনফিগার'),
    'sem-manual-att': tx('Semester Exam / Exam Setting / Manual Attendance Count', 'সেমিস্টার পরীক্ষা / সেটিং / ম্যানুয়াল হাজিরা গণনা'),
    'sem-grace-mark': tx('Semester Exam / Exam Setting / Grace Mark Config', 'সেমিস্টার পরীক্ষা / সেটিং / গ্রেস মার্ক কনফিগ'),
    'sem-mark-input': tx('Semester Exam / Mark Input', 'সেমিস্টার পরীক্ষা / নম্বর ইনপুট'),
    'sem-mark-process': tx('Semester Exam / Process / Mark Process', 'সেমিস্টার পরীক্ষা / প্রসেস / নম্বর প্রসেস'),
    'sem-result-process': tx('Semester Exam / Process / Result Process', 'সেমিস্টার পরীক্ষা / প্রসেস / ফলাফল প্রসেস'),
    'sem-merit-process': tx('Semester Exam / Process / Merit Process', 'সেমিস্টার পরীক্ষা / প্রসেস / মেধাক্রম প্রসেস'),
    'sem-rep-blank-markinput': tx('Semester Exam / Reports / Blank Sheet / Mark Input', 'সেমিস্টার পরীক্ষা / রিপোর্ট / ফাঁকা শীট / নম্বর ইনপুট'),
    'sem-rep-unassigned': tx('Semester Exam / Reports / Summary / Unassigned Marks', 'সেমিস্টার পরীক্ষা / রিপোর্ট / সারসংক্ষেপ / অসম্পূর্ণ নম্বর'),
    'sem-rep-passfail': tx('Semester Exam / Reports / Summary / Pass/Fail Info', 'সেমিস্টার পরীক্ষা / রিপোর্ট / সারসংক্ষেপ / পাস/ফেল তথ্য'),
    'sem-rep-grading': tx('Semester Exam / Reports / Summary / Grading Info', 'সেমিস্টার পরীক্ষা / রিপোর্ট / সারসংক্ষেপ / গ্রেডিং তথ্য'),
    'sem-rep-merit-list': tx('Semester Exam / Reports / Details / Merit List', 'সেমিস্টার পরীক্ষা / রিপোর্ট / বিস্তারিত / মেধা তালিকা'),
    'sem-rep-result-info': tx('Semester Exam / Reports / Details / Result Info', 'সেমিস্টার পরীক্ষা / রিপোর্ট / বিস্তারিত / ফলাফল তথ্য'),
    'sem-rep-fail-list': tx('Semester Exam / Reports / Details / Fail List', 'সেমিস্টার পরীক্ষা / রিপোর্ট / বিস্তারিত / অকৃতকার্য তালিকা'),
    'sem-rep-tabulation': tx('Semester Exam / Reports / Exam Layout / Tabulation Sheet', 'সেমিস্টার পরীক্ষা / রিপোর্ট / লেআউট / টেবুলেশন শীট'),
    'sem-rep-marksheet': tx('Semester Exam / Reports / Exam Layout / Mark Sheet', 'সেমিস্টার পরীক্ষা / রিপোর্ট / লেআউট / মার্কশিট'),
    // Combined Result
    'comb-create': tx('Combined Result / Setting / Create Name', 'সমন্বিত ফলাফল / সেটিং / নাম তৈরি'),
    'comb-assign': tx('Combined Result / Setting / Assign Exam', 'সমন্বিত ফলাফল / সেটিং / পরীক্ষা অ্যাসাইন'),
    'comb-config': tx('Combined Result / Setting / Configuration', 'সমন্বিত ফলাফল / সেটিং / কনফিগারেশন'),
    'comb-result-process': tx('Combined Result / Process / Result Process', 'সমন্বিত ফলাফল / প্রসেস / ফলাফল প্রসেস'),
    'comb-merit-process': tx('Combined Result / Process / Merit Process', 'সমন্বিত ফলাফল / প্রসেস / মেধাক্রম প্রসেস'),
    'comb-rep-merit-list': tx('Combined Result / Report / Details / Merit List', 'সমন্বিত ফলাফল / রিপোর্ট / বিস্তারিত / মেধা তালিকা'),
    'comb-rep-fail-list': tx('Combined Result / Report / Details / Fail List', 'সমন্বিত ফলাফল / রিপোর্ট / বিস্তারিত / অকৃতকার্য তালিকা'),
    'comb-rep-tabulation': tx('Combined Result / Report / Exam Layout / Tabulation Sheet', 'সমন্বিত ফলাফল / রিপোর্ট / লেআউট / টেবুলেশন শীট'),
    'comb-rep-marksheet': tx('Combined Result / Report / Exam Layout / Mark Sheet', 'সমন্বিত ফলাফল / রিপোর্ট / লেআউট / মার্কশিট'),
    'fee-setup': tx('Fees Management / Fee Mapping & Student Waivers', 'ফি ব্যবস্থাপনা / ফি ম্যাপিং ও ছাড়'),
    'fee-collect': tx('Fees Management / Quick Collection & Receipts', 'ফি ব্যবস্থাপনা / দ্রুত ফি আদায় ও রসিদ'),
    'fee-startup': tx('Fees Management / Settings / Fee Startup', 'ফি ব্যবস্থাপনা / সেটিংস / ফি স্টার্টআপ'),
    'fee-mapping': tx('Fees Management / Settings / Fee Mapping', 'ফি ব্যবস্থাপনা / সেটিংস / ফি ম্যাপিং'),
    'fee-amount-setup': tx('Fees Management / Settings / Amount Setup', 'ফি ব্যবস্থাপনা / সেটিংস / টাকার পরিমাণ সেটআপ'),
    'fee-date-setup': tx('Fees Management / Settings / Date Setup', 'ফি ব্যবস্থাপনা / সেটিংস / তারিখ ও জরিমানা সেটআপ'),
    'fee-remove-head': tx('Fees Management / Settings / Fee Remove / Fee Head', 'ফি ব্যবস্থাপনা / সেটিংস / ফি বাদ / ফি হেড'),
    'fee-remove-subhead': tx('Fees Management / Settings / Fee Remove / Fee SubHead', 'ফি ব্যবস্থাপনা / সেটিংস / ফি বাদ / ফি সাব-হেড'),
    'fee-waiver': tx('Fees Management / Waiver / Fee Waiver', 'ফি ব্যবস্থাপনা / ছাড় / ফি ছাড়'),
    'fee-quick-collect': tx('Fees Management / Fee Collection / Quick Collection', 'ফি ব্যবস্থাপনা / ফি আদায় / দ্রুত আদায়'),
    'fee-rep-ratio': tx('Fees Management / Report / Summary / Payment Ratio', 'ফি ব্যবস্থাপনা / রিপোর্ট / সারসংক্ষেপ / পেমেন্ট অনুপাত'),
    'fee-rep-headwise': tx('Fees Management / Report / Summary / Head Wise Report', 'ফি ব্যবস্থাপনা / রিপোর্ট / সারসংক্ষেপ / হেড ভিত্তিক রিপোর্ট'),
    'fee-rep-portfolio': tx('Fees Management / Report / Details / Fees Portfolio', 'ফি ব্যবস্থাপনা / রিপোর্ট / বিস্তারিত / ফি পোর্টফোলিও'),
    'fee-rep-paid': tx('Fees Management / Report / Details / Paid Info', 'ফি ব্যবস্থাপনা / রিপোর্ট / বিস্তারিত / পরিশোধিত তথ্য'),
    'fee-rep-unpaid': tx('Fees Management / Report / Details / Unpaid Info', 'ফি ব্যবস্থাপনা / রিপোর্ট / বিস্তারিত / বকেয়া তথ্য'),
    'fee-rep-waiver': tx('Fees Management / Report / Details / Waiver Info', 'ফি ব্যবস্থাপনা / রিপোর্ট / বিস্তারিত / ছাড় তথ্য'),
    'fee-rep-remove': tx('Fees Management / Report / Details / Fee Remove Info', 'ফি ব্যবস্থাপনা / রিপোর্ট / বিস্তারিত / বাদকৃত ফি তথ্য'),
    'fee-rep-online': tx('Fees Management / Report / Online Payment / Details', 'ফি ব্যবস্থাপনা / রিপোর্ট / অনলাইন পেমেন্ট / বিস্তারিত'),
    'fee-delete-collection': tx('Fees Management / Delete / Fee Collection', 'ফি ব্যবস্থাপনা / মুছে ফেলুন / ফি কালেকশন বাতিল'),
    'op-link-manage': tx('Open Payment / Settings / Link Manage', 'ওপেন পেমেন্ট / সেটিংস / লিংক ব্যবস্থাপনা'),
    'op-fee-config': tx('Open Payment / Settings / Fee Configure', 'ওপেন পেমেন্ট / সেটিংস / ফি কনফিগার'),
    'op-rep-transaction': tx('Open Payment / Report / Transaction', 'ওপেন পেমেন্ট / রিপোর্ট / লেনদেন'),
    'acc-voucher': tx('General Accounts / Vouchers & Fund Transfers', 'সাধারণ হিসাব / ভাউচার ও ফান্ড ট্রান্সফার'),
    'acc-reports': tx('General Accounts / Balance Sheet & Cash Flow', 'সাধারণ হিসাব / ব্যালেন্স শীট ও ক্যাশ ফ্লো'),
    'acc-v-payment': tx('General Accounts / Voucher Entry / Payment', 'সাধারণ হিসাব / ভাউচার এন্ট্রি / পেমেন্ট'),
    'acc-v-receipt': tx('General Accounts / Voucher Entry / Receipt', 'সাধারণ হিসাব / ভাউচার এন্ট্রি / রিসিপ্ট'),
    'acc-v-contra': tx('General Accounts / Voucher Entry / Contra', 'সাধারণ হিসাব / ভাউচার এন্ট্রি / কন্ট্রা'),
    'acc-v-journal': tx('General Accounts / Voucher Entry / Journal', 'সাধারণ হিসাব / ভাউচার এন্ট্রি / জার্নাল'),
    'acc-v-transfer': tx('General Accounts / Voucher Entry / Fund Transfer', 'সাধারণ হিসাব / ভাউচার এন্ট্রি / ফান্ড ট্রান্সফার'),
    'acc-v-delete': tx('General Accounts / Voucher Entry / Voucher Delete', 'সাধারণ হিসাব / ভাউচার এন্ট্রি / ভাউচার বাতিল'),
    'acc-rep-balance': tx('General Accounts / Core Reports / Balance Sheet', 'সাধারণ হিসাব / মূল রিপোর্ট / ব্যালেন্স শীট'),
    'acc-rep-trial': tx('General Accounts / Core Reports / Trial Balance', 'সাধারণ হিসাব / মূল রিপোর্ট / ট্রায়াল ব্যালেন্স'),
    'acc-rep-income': tx('General Accounts / Core Reports / Income Statement', 'সাধারণ হিসাব / মূল রিপোর্ট / আয়-ব্যয় বিবরণী'),
    'acc-rep-book': tx('General Accounts / Core Reports / Account Book', 'সাধারণ হিসাব / মূল রিপোর্ট / অ্যাকাউন্ট বুক'),
    'acc-rep-cashflow': tx('General Accounts / Core Reports / Cash Flow Statement', 'সাধারণ হিসাব / মূল রিপোর্ট / ক্যাশ ফ্লো স্টেটমেন্ট'),
    'acc-tx-voucher': tx('General Accounts / Transaction Reports / Voucher Wise', 'সাধারণ হিসাব / লেনদেন রিপোর্ট / ভাউচার ভিত্তিক'),
    'acc-tx-user': tx('General Accounts / Transaction Reports / User Wise', 'সাধারণ হিসাব / লেনদেন রিপোর্ট / ইউজার ভিত্তিক'),
    'acc-tx-transfer': tx('General Accounts / Transaction Reports / Fund Transfer', 'সাধারণ হিসাব / লেনদেন রিপোর্ট / ফান্ড ট্রান্সফার'),
    'routine-manage': tx('Routine Management / Class & Exam Routine', 'রুটিন ব্যবস্থাপনা / ক্লাস ও পরীক্ষার রুটিন'),
    'rt-create-class': tx('Routine / Create Routine / Class Routine', 'রুটিন / রুটিন তৈরি / ক্লাস রুটিন'),
    'rt-create-exam': tx('Routine / Create Routine / Exam Routine', 'রুটিন / রুটিন তৈরি / পরীক্ষার রুটিন'),
    'rt-rep-student': tx('Routine / Report / Student Routine', 'রুটিন / রিপোর্ট / শিক্ষার্থী রুটিন'),
    'rt-rep-hr': tx('Routine / Report / HR Routine', 'রুটিন / রিপোর্ট / শিক্ষক রুটিন'),
    'rt-rep-exam': tx('Routine / Report / Exam Routine', 'রুটিন / রিপোর্ট / পরীক্ষার রুটিন'),
    'layout-cards': tx('Layout & Certificate / ID Card, Admit & TC', 'কার্ড ও সনদপত্র / আইডি কার্ড, প্রবেশপত্র ও টিসি'),
    'ly-template-config': tx('Layout & Certificate / Template Config', 'কার্ড ও সনদপত্র / টেমপ্লেট কনফিগার'),
    'ly-student-id': tx('Layout & Certificate / Student ID Card', 'কার্ড ও সনদপত্র / শিক্ষার্থী আইডি কার্ড'),
    'ly-hr-id': tx('Layout & Certificate / HR ID Card', 'কার্ড ও সনদপত্র / শিক্ষক ও স্টাফ আইডি কার্ড'),
    'ly-admit-card': tx('Layout & Certificate / Admit Card', 'কার্ড ও সনদপত্র / প্রবেশপত্র'),
    'ly-seat-card': tx('Layout & Certificate / Seat Card', 'কার্ড ও সনদপত্র / সিট প্ল্যান কার্ড'),
    'ly-tc': tx('Layout & Certificate / Transfer Certificate', 'কার্ড ও সনদপত্র / ছাড়পত্র (TC)'),
    'ly-testimonial': tx('Layout & Certificate / Testimonial', 'কার্ড ও সনদপত্র / প্রশংসাপত্র'),
    'msg-sms': tx('Message & Notification / Send SMS & Templates', 'মেসেজ ও নোটিফিকেশন / এসএমএস ও টেমপ্লেট'),
    'msg-tpl-general': tx('Message / Create / General Template', 'মেসেজ / তৈরি / সাধারণ টেমপ্লেট'),
    'msg-tpl-custom': tx('Message / Create / Custom Template', 'মেসেজ / তৈরি / কাস্টম টেমপ্লেট'),
    'msg-phonebook': tx('Message / Create / Phone Book', 'মেসেজ / তৈরি / ফোন বুক'),
    'msg-purchase-sms': tx('Message / Create / Purchase SMS', 'মেসেজ / তৈরি / এসএমএস ক্রয়'),
    'msg-send-notification': tx('Message / Send SMS / Notification Wise', 'মেসেজ / এসএমএস পাঠান / নোটিফিকেশন ভিত্তিক'),
    'msg-send-person': tx('Message / Send SMS / Person Wise', 'মেসেজ / এসএমএস পাঠান / ব্যক্তি ভিত্তিক'),
    'msg-rep-sent': tx('Message / Report / Send SMS', 'মেসেজ / রিপোর্ট / প্রেরিত এসএমএস'),
    'msg-rep-purchase': tx('Message / Report / Purchase SMS', 'মেসেজ / রিপোর্ট / এসএমএস ক্রয়'),
    'adm-online': tx('Administration / Online Admission', 'প্রশাসন / অনলাইন ভর্তি'),
    'adm-link-manage': tx('Online Admission / Setting / Link Manage', 'অনলাইন ভর্তি / সেটিংস / লিংক ব্যবস্থাপনা'),
    'adm-subject-mapping': tx('Online Admission / Setting / Subject Mapping', 'অনলাইন ভর্তি / সেটিংস / বিষয় ম্যাপিং'),
    'adm-fee-config': tx('Online Admission / Setting / Fee Config', 'অনলাইন ভর্তি / সেটিংস / ফি কনফিগার'),
    'adm-config': tx('Online Admission / Setting / Admission Config', 'অনলাইন ভর্তি / সেটিংস / ভর্তি কনফিগার'),
    'adm-admit-student': tx('Online Admission / Process / Admit Student', 'অনলাইন ভর্তি / প্রসেস / শিক্ষার্থী ভর্তি'),
    'adm-exam-marks': tx('Online Admission / Process / Admission Exam Marks', 'অনলাইন ভর্তি / প্রসেস / ভর্তি পরীক্ষার নম্বর'),
    'adm-rep-fund': tx('Online Admission / Report / Fund Wise Report', 'অনলাইন ভর্তি / রিপোর্ট / ফান্ড ভিত্তিক রিপোর্ট'),
    'adm-rep-applicant-info': tx('Online Admission / Report / Applicant Info', 'অনলাইন ভর্তি / রিপোর্ট / আবেদনকারীর তথ্য'),
    'adm-rep-register': tx('Online Admission / Report / Admission Register', 'অনলাইন ভর্তি / রিপোর্ট / ভর্তি রেজিস্টার'),
    'adm-rep-collection': tx('Online Admission / Report / Collection Info', 'অনলাইন ভর্তি / রিপোর্ট / আদায় তথ্য'),
    'adm-rep-subject': tx('Online Admission / Report / Subject Details', 'অনলাইন ভর্তি / রিপোর্ট / বিষয় বিস্তারিত'),
    'portal-users': tx('Administration / Portal Users & Role Permissions', 'প্রশাসন / পোর্টাল ইউজার ও অনুমতি'),
    'um-create-role': tx('User Management / Role & Permission / Create Role', 'ইউজার ব্যবস্থাপনা / রোল ও অনুমতি / রোল তৈরি'),
    'um-create-user': tx('User Management / Role & Permission / Create User', 'ইউজার ব্যবস্থাপনা / রোল ও অনুমতি / ইউজার তৈরি'),
    'um-auto-enroll': tx('User Management / Auto Enroll', 'ইউজার ব্যবস্থাপনা / অটো এনরোল'),
    'view-profile': tx('View Profile', 'ব্যবহারকারী প্রোফাইল'),
    'help-support': tx('Help Mate / Support Portal', 'হেল্প মেট / সাপোর্ট পোর্টাল'),
    'help-subscription': tx('Help Mate / Subscription Info', 'হেল্প মেট / সাবস্ক্রিপশন তথ্য'),
    'help-billing': tx('Help Mate / Billing Info', 'হেল্প মেট / বিলিং তথ্য'),
    'help-token': tx('Help Mate / Token Submit', 'হেল্প মেট / টোকেন সাবমিট'),
    'coming-soon': comingSoonLabel.label || tx('Upcoming Module', 'আসন্ন মডিউল'),
  };

  const activeNavTrail = useMemo(() => {
    const ancestorIds = new Set<string>();
    const allTrailIds = new Set<string>();
    let parentChain: string[] = [];
    let currentTitle = '';

    const searchNodes = (
      nodes: SidebarNavItem[],
      ancestors: string[],
      labels: string[]
    ): boolean => {
      for (const node of nodes) {
        const nodeLabel = tx(node.label, SIDEBAR_ITEM_BN[node.id] || node.label);
        if (node.children && node.children.length > 0) {
          if (searchNodes(node.children, [...ancestors, node.id], [...labels, nodeLabel])) {
            return true;
          }
        } else {
          const matchesComingSoon =
            node.screen === 'coming-soon' && comingSoonLabel.label === node.label;
          if (node.screen === activeScreen && (node.screen !== 'coming-soon' || matchesComingSoon)) {
            for (const aid of ancestors) ancestorIds.add(aid);
            for (const aid of ancestors) allTrailIds.add(aid);
            allTrailIds.add(node.id);
            parentChain = labels;
            currentTitle = nodeLabel;
            return true;
          }
        }
      }
      return false;
    };

    for (const section of SIDEBAR_SECTIONS) {
      for (const grp of section.groups) {
        const grpLabel = tx(grp.label, SIDEBAR_GROUP_BN[grp.id] || grp.label);
        if (searchNodes(grp.children, [grp.id], [grpLabel])) {
          return { ancestorIds, allTrailIds, parentChain, currentTitle };
        }
      }
    }

    const fallbackFull = screenTitleMap[activeScreen] || '';
    const parts = fallbackFull.split(' / ').map((s) => s.trim()).filter(Boolean);
    currentTitle = parts.length > 0 ? parts[parts.length - 1] : fallbackFull;
    parentChain = parts.length > 1 ? parts.slice(0, -1) : [];

    return { ancestorIds, allTrailIds, parentChain, currentTitle };
  }, [activeScreen, comingSoonLabel.label, screenTitleMap, tx]);

  const activeAncestorKey = useMemo(
    () => Array.from(activeNavTrail.ancestorIds).join('|'),
    [activeNavTrail.ancestorIds]
  );

  useEffect(() => {
    if (!activeAncestorKey) return;
    const ids = activeAncestorKey.split('|').filter(Boolean);
    setExpandedGroups((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const id of ids) {
        if (!next[id]) {
          next[id] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [activeAncestorKey]);

  const allTopLevelGroupIds = useMemo(
    () => SIDEBAR_SECTIONS.flatMap((sec) => sec.groups.map((g) => g.id)),
    []
  );

  const normalizedQuery = menuSearch.trim().toLowerCase();
  const showHomeNav = !normalizedQuery || 'home profile calendar হোম প্রোফাইল ক্যালেন্ডার'.includes(normalizedQuery);
  const showDashboardNav =
    institute.enabledModules.includes('dashboard') &&
    (!normalizedQuery || 'dashboard analytics overview ড্যাশবোর্ড'.includes(normalizedQuery));

  const sidebarBody = (
    <div className="flex flex-col h-full overflow-hidden bg-white text-slate-700 border-r border-slate-200">
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {institute.logoDataUrl ? (
            <img
              src={institute.logoDataUrl}
              alt={`${institute.name} logo`}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover bg-slate-50 border border-slate-200 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#1d4ed8] to-[#2563eb] text-white font-bold text-xs flex items-center justify-center shrink-0">
              {institute.logoInitials}
            </div>
          )}
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-900 truncate">{institute.name}</div>
            <div className="text-[11px] text-slate-500 font-mono-num">ID: {institute.code}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
              setDesktopSidebarOpen(false);
            }
            closeOverlaysWithHistory();
          }}
          className="p-1 text-slate-400 hover:text-slate-700 rounded-md"
          aria-label={tx('Close menu', 'মেনু বন্ধ করুন')}
          title={tx('Hide menu', 'মেনু লুকান')}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Search Menu Bar */}
      <div className="px-3 pt-3 pb-2 shrink-0">
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
          <input
            type="text"
            value={menuSearch}
            onChange={(e) => setMenuSearch(e.target.value)}
            placeholder={tx('Search menu...', 'মেনু খুঁজুন...')}
            className="w-full pl-8 pr-7 py-2 text-xs text-slate-800 placeholder:text-slate-400 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#2563eb] focus:outline-none focus:ring-2 focus:ring-[#2563eb]/20"
          />
          {menuSearch && (
            <button
              type="button"
              onClick={() => setMenuSearch('')}
              className="absolute right-2 text-slate-400 hover:text-slate-600"
              aria-label={tx('Clear menu search', 'সার্চ মুছুন')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-4 pt-1 space-y-4">
        {/* Top-level Home & Dashboard links */}
        {(showHomeNav || showDashboardNav) && (
          <div className="space-y-1 pb-2 border-b border-slate-100">
            {showHomeNav && (
              <button
                type="button"
                onClick={() => handleSelectNav('home', tx('Home', 'হোম'))}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs rounded-lg transition-colors text-left ${
                  activeScreen === 'home'
                    ? 'bg-blue-50 text-[#1d4ed8] font-semibold border border-blue-200'
                    : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100/80'
                }`}
              >
                <Home className={`w-4 h-4 shrink-0 ${activeScreen === 'home' ? 'text-[#2563eb]' : 'text-slate-500'}`} />
                <span className="truncate">{tx('Home', 'হোম')}</span>
              </button>
            )}
            {showDashboardNav && (
              <button
                type="button"
                onClick={() => handleSelectNav('dashboard', tx('Dashboard', 'ড্যাশবোর্ড'))}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs rounded-lg transition-colors text-left ${
                  activeScreen === 'dashboard'
                    ? 'bg-blue-50 text-[#1d4ed8] font-semibold border border-blue-200'
                    : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100/80'
                }`}
              >
                <LayoutGrid className={`w-4 h-4 shrink-0 ${activeScreen === 'dashboard' ? 'text-[#2563eb]' : 'text-slate-500'}`} />
                <span className="truncate">{tx('Dashboard', 'ড্যাশবোর্ড')}</span>
              </button>
            )}
          </div>
        )}

        {SIDEBAR_SECTIONS.map((section) => {
          const visibleGroups = section.groups.filter((grp) =>
            institute.enabledModules.includes(grp.moduleId)
          );
          if (visibleGroups.length === 0) return null;
          const sectionLabelBn = SIDEBAR_SECTION_BN[section.title] || section.title;

          const renderedGroups = visibleGroups
            .map((grp) => {
              const groupLabelBn = SIDEBAR_GROUP_BN[grp.id] || grp.label;
              const matchesDeepNode = (node: SidebarNavItem): boolean => {
                const nodeLabelBn = SIDEBAR_ITEM_BN[node.id] || node.label;
                if (
                  node.label.toLowerCase().includes(normalizedQuery) ||
                  nodeLabelBn.toLowerCase().includes(normalizedQuery)
                ) {
                  return true;
                }
                return Boolean(node.children?.some(matchesDeepNode));
              };
              const visibleChildren = grp.children.filter((ch) => {
                if (!institute.enabledModules.includes(ch.moduleId) || !canViewScreen(ch.screen)) {
                  return false;
                }
                if (!normalizedQuery) return true;
                const matchesGroup =
                  grp.label.toLowerCase().includes(normalizedQuery) ||
                  groupLabelBn.toLowerCase().includes(normalizedQuery) ||
                  section.title.toLowerCase().includes(normalizedQuery) ||
                  sectionLabelBn.toLowerCase().includes(normalizedQuery);
                return matchesGroup || matchesDeepNode(ch);
              });
              if (visibleChildren.length === 0) return null;
              const isGroupOpen = normalizedQuery ? true : !!expandedGroups[grp.id];
              const isGroupOnTrail = activeNavTrail.allTrailIds.has(grp.id);
              const GroupIcon = getSidebarGroupIcon(grp.id);
              const renderSidebarNode = (
                item: SidebarNavItem,
                siblingFolderIds: string[],
                depth: number
              ): React.ReactNode => {
                const itemLabel = tx(item.label, SIDEBAR_ITEM_BN[item.id] || item.label);
                const ItemIcon = getSidebarItemIcon(item.id);
                if (item.children && item.children.length > 0) {
                  const subItems = item.children.filter((sub) => {
                    if (!institute.enabledModules.includes(sub.moduleId) || !canViewScreen(sub.screen)) {
                      return false;
                    }
                    if (!normalizedQuery) return true;
                    return (
                      matchesDeepNode(sub) ||
                      item.label.toLowerCase().includes(normalizedQuery) ||
                      itemLabel.toLowerCase().includes(normalizedQuery) ||
                      grp.label.toLowerCase().includes(normalizedQuery) ||
                      groupLabelBn.toLowerCase().includes(normalizedQuery)
                    );
                  });
                  if (subItems.length === 0) return null;
                  const isSubOpen = normalizedQuery ? true : !!expandedGroups[item.id];
                  const isNodeOnTrail = activeNavTrail.allTrailIds.has(item.id);
                  const nestedSiblingIds = subItems
                    .filter((s) => s.children && s.children.length > 0)
                    .map((s) => s.id);
                  return (
                    <div key={item.id} className="space-y-0.5">
                      <button
                        type="button"
                        onClick={() => toggleGroup(item.id, siblingFolderIds)}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs rounded-md transition-colors text-left ${
                          isNodeOnTrail
                            ? 'bg-blue-50 text-[#1e40af] font-semibold'
                            : isSubOpen
                            ? 'bg-slate-200/60 text-slate-900 font-semibold'
                            : 'text-slate-700 font-medium hover:text-slate-900 hover:bg-slate-100/80'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <ItemIcon
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isNodeOnTrail ? 'text-[#2563eb]' : 'text-slate-500'
                            }`}
                            strokeWidth={1.75}
                          />
                          <span className="truncate">{itemLabel}</span>
                        </span>
                        <ChevronRight
                          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                            isSubOpen ? 'rotate-90' : ''
                          } ${
                            isNodeOnTrail ? 'text-[#2563eb]' : 'text-slate-400'
                          }`}
                        />
                      </button>
                      <AnimatePresence initial={false}>
                        {isSubOpen && (
                          <motion.div
                            key={`sub-${item.id}`}
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                            className="overflow-hidden"
                          >
                            <div
                              className={`pl-2.5 py-0.5 space-y-0.5 border-l-2 ml-3 ${
                                isNodeOnTrail ? 'border-[#2563eb]' : 'border-slate-200'
                              }`}
                            >
                              {subItems.map((sub) =>
                                renderSidebarNode(sub, nestedSiblingIds, depth + 1)
                              )}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                }

                const isActive =
                  activeScreen === item.screen &&
                  (item.screen !== 'coming-soon' || comingSoonLabel.label === item.label);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNav(item.screen, itemLabel, item.phaseLabel)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs rounded-md transition-colors text-left ${
                      isActive
                        ? 'bg-[#2563eb] text-white font-semibold shadow-xs'
                        : depth > 0
                        ? 'text-slate-600 hover:text-slate-900 hover:bg-white/90'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {depth > 0 ? (
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isActive ? 'bg-white' : 'bg-slate-400'
                          }`}
                          aria-hidden="true"
                        />
                      ) : (
                        <ItemIcon
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isActive ? 'text-white' : 'text-slate-500'
                          }`}
                          strokeWidth={1.75}
                        />
                      )}
                      <span className="truncate">{itemLabel}</span>
                    </span>
                    {item.phaseLabel && (
                      <span
                        className={`text-[10px] shrink-0 ml-1 ${
                          isActive ? 'text-blue-100' : 'text-slate-400'
                        }`}
                      >
                        {item.phaseLabel}
                      </span>
                    )}
                  </button>
                );
              };

              const level2FolderIds = visibleChildren
                .filter((ch) => ch.children && ch.children.length > 0)
                .map((ch) => ch.id);

              return (
                <div
                  key={grp.id}
                  className={
                    isGroupOpen || isGroupOnTrail
                      ? 'bg-slate-50/90 border border-slate-200/90 rounded-xl p-1 transition-colors'
                      : ''
                  }
                >
                  <button
                    type="button"
                    onClick={() => toggleGroup(grp.id, allTopLevelGroupIds)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 text-xs rounded-lg transition-colors text-left ${
                      isGroupOnTrail
                        ? 'bg-blue-50 text-[#1e40af] font-bold'
                        : isGroupOpen
                        ? 'text-slate-900 font-bold hover:bg-slate-100/80'
                        : 'text-slate-800 font-semibold hover:bg-slate-100/80'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <GroupIcon
                        className={`w-4 h-4 shrink-0 ${
                          isGroupOnTrail || isGroupOpen ? 'text-[#2563eb]' : 'text-slate-500'
                        }`}
                        strokeWidth={1.85}
                      />
                      <span className="truncate">{tx(grp.label, groupLabelBn)}</span>
                    </span>
                    <ChevronRight
                      className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                        isGroupOpen ? 'rotate-90' : ''
                      } ${
                        isGroupOnTrail ? 'text-[#2563eb]' : isGroupOpen ? 'text-slate-500' : 'text-slate-400'
                      }`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {isGroupOpen && (
                      <motion.div
                        key={`grp-${grp.id}`}
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                        className="overflow-hidden"
                      >
                        <div className="mt-1 pl-2 space-y-0.5 border-l-2 border-slate-200 ml-3">
                          {visibleChildren.map((item) =>
                            renderSidebarNode(item, level2FolderIds, 0)
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })
            .filter(Boolean);

          if (renderedGroups.length === 0) return null;

          return (
            <div key={section.title}>
              <div className="px-2.5 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {tx(section.title, sectionLabelBn)}
              </div>
              <div className="space-y-1">{renderedGroups}</div>
            </div>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-200 bg-slate-50/70 text-xs text-slate-600 shrink-0">
        <div className="truncate font-semibold text-slate-900">{resolvedDisplayName}</div>
        <div className="text-[11px] text-slate-500 capitalize mt-0.5 truncate">
          {currentEmail} · {isSupportMode ? tx('Super Admin', 'সুপার অ্যাডমিন') : currentRole}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen print:min-h-0 print:block print:bg-white bg-slate-50 flex">
      {/* Desktop Sidebar (auto-collapses to left on inner pages) */}
      <aside
        aria-hidden={!desktopSidebarOpen}
        className={`hidden lg:block print:hidden shrink-0 sticky top-0 h-screen overflow-hidden transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          desktopSidebarOpen ? 'w-[264px]' : 'w-0 pointer-events-none'
        }`}
      >
        <div
          className={`w-[264px] h-full transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            desktopSidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {sidebarBody}
        </div>
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {sidebarOpen && (
          <div className="fixed inset-0 h-dvh overflow-hidden z-50 lg:hidden print:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="absolute inset-0 bg-slate-900/40 backdrop-blur-[1px]"
              onClick={closeOverlaysWithHistory}
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-[272px] h-full shadow-xl"
            >
              {sidebarBody}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Vibrant Royal Blue Header */}
        <header className="print:hidden h-12 sm:h-16 bg-gradient-to-r from-[#1e40af] via-[#1d4ed8] to-[#2563eb] text-white px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3 sticky top-0 z-20 shadow-xs">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
                  setDesktopSidebarOpen((prev) => !prev);
                } else {
                  setSidebarOpen(true);
                }
              }}
              className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center text-white/95 hover:text-white hover:bg-white/15 rounded-lg transition-colors shrink-0"
              aria-label={tx('Toggle menu', 'মেনু খুলুন/বন্ধ করুন')}
              title={desktopSidebarOpen ? tx('Hide menu', 'মেনু লুকান') : tx('Open menu', 'মেনু খুলুন')}
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs sm:text-sm font-semibold text-white truncate">
              {screenTitleMap[activeScreen]}
            </div>
          </div>

          <div ref={headerActionsRef} className="flex items-center gap-1.5 sm:gap-2 shrink-0 relative">
            {isSupportMode && (
              <button
                type="button"
                onClick={handleExitSupportClean}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-[#1e40af] bg-white hover:bg-blue-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden md:inline">
                  {tx('Super Admin Console', 'সুপার অ্যাডমিন কনসোল')}
                </span>
              </button>
            )}

            <LanguageToggle variant="header" />

            {/* Refresh Workspace Data Button */}
            <button
              type="button"
              onClick={() => void loadWorkspaceData(true)}
              disabled={refreshing || loadingConfigs}
              className="p-2 text-white/90 hover:text-white hover:bg-white/15 rounded-lg transition-colors disabled:opacity-60"
              aria-label={tx('Refresh workspace data', 'তথ্য রিফ্রেশ করুন')}
              title={tx('Refresh', 'রিফ্রেশ')}
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>

            {/* Notifications Popover Trigger */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setProfileOpen(false);
                }}
                className="relative p-2 text-white/90 hover:text-white hover:bg-white/15 rounded-lg transition-colors"
                aria-label={tx('Notifications', 'নোটিফিকেশন')}
                title={tx('Notifications', 'নোটিফিকেশন')}
              >
                <Bell className="w-4 h-4" />
                {unreadNotifCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadNotifCount}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -6, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.96 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    style={{ transformOrigin: 'top right' }}
                    className="absolute right-0 mt-2 w-[calc(100vw-1.5rem)] max-w-80 sm:w-80 bg-white text-slate-900 border border-slate-200 rounded-xl shadow-lg overflow-hidden z-30"
                  >
                    <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">
                        {tx('Portal Alerts', 'পোর্টাল নোটিশ')} ({portalNotifications.length})
                      </span>
                      {unreadNotifCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setReadNotifIds(portalNotifications.map((n) => n.id))}
                          className="text-[11px] font-semibold text-[#2563eb] hover:underline"
                        >
                          {tx('Mark all read', 'সব পঠিত করুন')}
                        </button>
                      )}
                    </div>
                    {portalNotifications.length === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-slate-500">
                        {tx('All caught up. No pending alerts.', 'কোনো নতুন নোটিশ বা সতর্কবার্তা নেই।')}
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                        {portalNotifications.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setReadNotifIds((prev) =>
                                prev.includes(item.id) ? prev : [...prev, item.id]
                              );
                              navigateToScreen(item.screen);
                              setNotifOpen(false);
                            }}
                            className="w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors"
                          >
                            <div className="text-xs font-semibold text-slate-900">{item.title}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5">{item.detail}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Profile Avatar Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((o) => !o);
                  setNotifOpen(false);
                }}
                className="w-9 h-9 rounded-full bg-white text-[#1e40af] font-bold text-xs flex items-center justify-center hover:bg-blue-50 transition-colors shrink-0 overflow-hidden"
                aria-label={tx('Account menu', 'অ্যাকাউন্ট মেনু')}
                title={resolvedDisplayName}
              >
                {resolvedProfilePhotoUrl ? (
                  <img
                    src={resolvedProfilePhotoUrl}
                    alt={resolvedDisplayName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  resolvedInitials
                )}
              </button>

              <AnimatePresence>
                {profileOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -6, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.96 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    style={{ transformOrigin: 'top right' }}
                    className="absolute right-0 mt-2 w-[calc(100vw-1.5rem)] max-w-64 sm:w-64 bg-white text-slate-900 border border-slate-200 rounded-xl shadow-lg overflow-hidden z-30"
                  >
                    <div className="px-4 py-3 border-b border-slate-100">
                      <div className="text-xs font-bold text-slate-900 truncate">
                        {resolvedDisplayName}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                        {currentEmail}
                      </div>
                    </div>
                    <div className="p-1.5 space-y-0.5">
                      <div className="px-3 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        {tx('Account', 'অ্যাকাউন্ট')}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigateToScreen('view-profile');
                          setProfileOpen(false);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-700 hover:bg-slate-100 rounded-lg text-left transition-colors"
                      >
                        <UserIcon className="w-3.5 h-3.5 text-[#2563eb]" />
                        <span>{tx('View Profile', 'প্রোফাইল দেখুন')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false);
                          setChangePasswordOpen(true);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-700 hover:bg-slate-100 rounded-lg text-left transition-colors"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-[#2563eb]" />
                        <span>{tx('Change Password', 'পাসওয়ার্ড পরিবর্তন')}</span>
                      </button>
                    </div>
                    <div className="p-1.5 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false);
                          void handleSignOutClean();
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 rounded-lg text-left transition-colors"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>{tx('Logout', 'লগআউট')}</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        <main className="flex-1 min-w-0 p-3 sm:p-6 pb-20 lg:pb-6 max-w-7xl w-full mx-auto print:p-0 print:pb-0 print:max-w-none print:m-0">
          <Suspense
            fallback={
              <div className="space-y-4">
                <div className="h-20 bg-white border border-slate-200 rounded-xl animate-pulse" />
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
                  ))}
                </div>
              </div>
            }
          >
          {activeScreen !== 'home' && (
            <div className="print:hidden mb-4 pb-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-xs text-slate-500">
                  <button
                    type="button"
                    onClick={() => navigateToScreen('home')}
                    className="inline-flex items-center gap-1 hover:text-[#1d4ed8] transition-colors font-medium"
                  >
                    <Home className="w-3.5 h-3.5" />
                    <span>{tx('Home', 'হোম')}</span>
                  </button>
                  {activeNavTrail.parentChain.map((part, idx) => (
                    <React.Fragment key={`${part}-${idx}`}>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <button
                        type="button"
                        onClick={() => {
                          if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
                            setDesktopSidebarOpen(true);
                          } else {
                            setSidebarOpen(true);
                          }
                        }}
                        className="hover:text-[#1d4ed8] transition-colors"
                      >
                        {part}
                      </button>
                    </React.Fragment>
                  ))}
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="font-semibold text-[#1d4ed8]">{activeNavTrail.currentTitle}</span>
                </nav>
                <h1 className="text-base sm:text-lg font-bold text-slate-900 mt-1">
                  {activeNavTrail.currentTitle}
                </h1>
              </div>
              {(activeScreen === 'view-profile' || activeScreen === 'coming-soon' || Boolean(configError)) && (
                <button
                  type="button"
                  onClick={() => navigateToScreen('home')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-[#1d4ed8] bg-white border border-slate-200 hover:border-blue-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Home className="w-3.5 h-3.5" />
                  <span>{tx('Back to Home', 'হোমে ফিরুন')}</span>
                </button>
              )}
            </div>
          )}

          {configError && (
            <div className="ip-anim-toast mb-5 p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex flex-wrap items-center justify-between gap-3">
              <span>{configError}</span>
              <button
                type="button"
                onClick={() => void loadWorkspaceData(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-900 bg-white border border-rose-300 hover:bg-rose-100 rounded-lg transition-colors shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{tx('Retry', 'আবার চেষ্টা করুন')}</span>
              </button>
            </div>
          )}

          {loadingConfigs ||
          loadingScreenData ||
          getRequiredResourcesForScreen(activeScreen).some((k) => !loadedResources[k]) ? (
            <div className="space-y-4">
              <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
                ))}
              </div>
            </div>
          ) : (
            <div key={activeScreen} className="ip-anim-screen">
              {activeScreen === 'home' ? (
            <InstituteHome
              institute={institute}
              currentEmail={currentEmail}
              currentDisplayName={resolvedDisplayName}
              currentRole={currentRole}
              isSupportMode={isSupportMode}
              userPhotoUrl={resolvedProfilePhotoUrl}
              canEditSettings={getModulePerm('settings') === 'edit'}
              canAccessSms={
                institute.enabledModules.includes('messages') &&
                (isAdminOrSupport || getModulePerm('students') !== 'none')
              }
              masterConfig={masterConfig}
              calendarConfig={calendarConfig}
              onNavigate={navigateToScreen}
            />
          ) : activeScreen === 'dashboard' ? (
            <InstituteDashboard
              institute={institute}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              calendarConfig={calendarConfig}
              todayAttendance={todayAttendance}
              students={students}
              staff={staff}
              examSetup={examSetup}
              feeConfig={feeConfig}
              smsConfig={smsConfig}
              refreshNonce={dashboardRefreshToken}
              onNavigate={navigateToScreen}
            />
          ) : (activeScreen === 'ms-class-mapping' ||
              activeScreen === 'ms-subjects' ||
              activeScreen === 'ms-subject-configure' ||
              activeScreen === 'ms-fourth-subject-assign' ||
              activeScreen === 'ms-irregular-assign' ||
              activeScreen === 'ms-irregular-update' ||
              activeScreen === 'ms-academic-calendar' ||
              activeScreen === 'ms-institute-profile' ||
              activeScreen === 'ms-startup' ||
              activeScreen === 'ms-general-config') &&
            masterConfig &&
            mappingsConfig &&
            subjectsConfig &&
            calendarConfig ? (
            <MasterSettings
              mode={activeScreen}
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('settings') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              calendarConfig={calendarConfig}
              feeConfig={feeConfig}
              students={students}
              onMasterUpdated={setMasterConfig}
              onMappingsUpdated={setMappingsConfig}
              onSubjectsUpdated={setSubjectsConfig}
              onCalendarUpdated={setCalendarConfig}
              onInstituteUpdated={onInstitutePatched}
              onNavigate={navigateToScreen}
            />
          ) : (activeScreen === 'stu-enrollment' || activeScreen === 'stu-excel') && masterConfig ? (
            <StudentEnrollment
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('students') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig ?? undefined}
              students={students}
              existingStudentsCount={students.length}
              initialTab={activeScreen === 'stu-excel' ? 'csv' : 'manual'}
              onEnrolled={handleStudentsUpdated}
            />
          ) : activeScreen === 'stu-directory' && masterConfig ? (
            <StudentDirectory
              mode="stu-directory"
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('students') === 'edit'}
              masterConfig={masterConfig}
              students={students}
              onStudentsUpdated={handleStudentsUpdated}
              onGoEnroll={() => navigateToScreen('stu-enrollment')}
            />
          ) : (activeScreen === 'stu-update-basic' ||
              activeScreen === 'stu-update-academic' ||
              activeScreen === 'stu-update-id' ||
              activeScreen === 'stu-update-other' ||
              activeScreen === 'stu-update-status' ||
              activeScreen === 'stu-promo-merit' ||
              activeScreen === 'stu-promo-without' ||
              activeScreen === 'stu-promo-pushback' ||
              activeScreen === 'stu-promotion' ||
              activeScreen === 'stu-rep-total' ||
              activeScreen === 'stu-rep-gender' ||
              activeScreen === 'stu-rep-religion' ||
              activeScreen === 'stu-rep-list') &&
            masterConfig ? (
            <StudentInfoSuite
              mode={activeScreen === 'stu-promotion' ? 'stu-promo-without' : activeScreen}
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('students') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig ?? undefined}
              examSetup={examSetup ?? undefined}
              students={students}
              onStudentsUpdated={handleStudentsUpdated}
              onGoEnroll={() => navigateToScreen('stu-enrollment')}
              onNavigateUpdateTab={(screen) => navigateToScreen(screen)}
              onNavigatePromoTab={(screen) => navigateToScreen(screen)}
              onNavigateReportTab={(screen) => navigateToScreen(screen)}
            />
          ) : (activeScreen === 'att-take' ||
              activeScreen === 'att-take-exam' ||
              activeScreen === 'att-reports' ||
              activeScreen === 'att-leave-type' ||
              activeScreen === 'att-leave') &&
            masterConfig ? (
            <AttendanceManager
              mode={
                activeScreen === 'att-take-exam'
                  ? 'att-take'
                  : activeScreen === 'att-leave-type'
                  ? 'att-leave'
                  : activeScreen
              }
              initialAttMode={activeScreen === 'att-take-exam' ? 'exam' : 'daily'}
              initialLeaveTab={activeScreen === 'att-leave-type' ? 'types' : 'applications'}
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('attendance') === 'edit'}
              masterConfig={masterConfig}
              students={students}
              onAttendanceSaved={handleAttendanceSaved}
              onSmsBalancesUpdated={(masking, nonMasking) =>
                onInstitutePatched({
                  smsBalanceMasking: masking,
                  smsBalanceNonMasking: nonMasking,
                })
              }
              onGoEnroll={() => navigateToScreen('stu-enrollment')}
            />
          ) : (activeScreen === 'att-time-day' ||
              activeScreen === 'att-id-map' ||
              activeScreen === 'att-blank-daily' ||
              activeScreen === 'att-blank-exam' ||
              activeScreen === 'att-rep-student' ||
              activeScreen === 'att-rep-section' ||
              activeScreen === 'att-rep-sheet' ||
              activeScreen === 'att-rep-leave' ||
              activeScreen === 'att-device-log') &&
            masterConfig ? (
            <StudentAttendanceSuite
              mode={activeScreen}
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('attendance') === 'edit'}
              masterConfig={masterConfig}
              students={students}
              onStudentsUpdated={handleStudentsUpdated}
              onAttendanceSaved={handleAttendanceSaved}
            />
          ) : (activeScreen === 'hr-staff' ||
              activeScreen === 'hr-enrollment-form' ||
              activeScreen === 'hr-assign' ||
              activeScreen === 'hr-subject-teacher' ||
              activeScreen === 'hr-class-teacher') &&
            masterConfig &&
            subjectsConfig ? (
            <HrStaffManager
              mode={
                activeScreen === 'hr-staff' || activeScreen === 'hr-enrollment-form'
                  ? 'hr-staff'
                  : 'hr-assign'
              }
              initialAssignTab={activeScreen === 'hr-subject-teacher' ? 'subject' : 'class'}
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('hr') === 'edit'}
              canSyncPrincipal={isAdminOrSupport}
              masterConfig={masterConfig}
              subjectsConfig={subjectsConfig}
              staff={staff}
              assignments={hrAssignments}
              onStaffUpdated={handleStaffUpdated}
              onInstituteUpdated={onInstitutePatched}
              onAssignmentsUpdated={setHrAssignments}
            />
          ) : (activeScreen === 'hr-settings' ||
              activeScreen === 'hr-excel-form' ||
              activeScreen === 'hr-profile' ||
              activeScreen === 'hr-status' ||
              activeScreen === 'hr-account-mapping' ||
              activeScreen === 'hr-assigned-subjects' ||
              activeScreen === 'hr-teacher-list') &&
            masterConfig ? (
            <HrReferenceSuite
              mode={activeScreen}
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('hr') === 'edit'}
              masterConfig={masterConfig}
              staff={staff}
              assignments={hrAssignments}
              onStaffUpdated={handleStaffUpdated}
              onGoEnroll={() => navigateToScreen('hr-enrollment-form')}
            />
          ) : (activeScreen === 'hr-att' ||
              activeScreen === 'hr-take-attendance' ||
              activeScreen === 'hr-leave-type' ||
              activeScreen === 'hr-leave-manage' ||
              activeScreen === 'hr-payroll') &&
            masterConfig ? (
            <HrOperationsManager
              mode={activeScreen === 'hr-payroll' ? 'hr-payroll' : 'hr-att'}
              initialAttSubTab={
                activeScreen === 'hr-leave-type'
                  ? 'leave-types'
                  : activeScreen === 'hr-leave-manage'
                  ? 'leave-apps'
                  : 'daily'
              }
              institute={institute}
              currentUid={currentUid}
              canEdit={
                activeScreen === 'hr-payroll'
                  ? getModulePerm('payroll') === 'edit'
                  : getModulePerm('hr') === 'edit'
              }
              masterConfig={masterConfig}
              staff={staff}
              onGoStaffDirectory={() => navigateToScreen('hr-enrollment-form')}
            />
          ) : (activeScreen === 'hr-att-type' ||
              activeScreen === 'hr-att-time-setup' ||
              activeScreen === 'hr-att-id-mapping' ||
              activeScreen === 'hr-att-record' ||
              activeScreen === 'hr-leave-info' ||
              activeScreen === 'hr-device-log') &&
            masterConfig ? (
            <HrAttendanceSuite
              mode={activeScreen}
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('hr') === 'edit'}
              masterConfig={masterConfig}
              staff={staff}
              onStaffUpdated={handleStaffUpdated}
            />
          ) : activeScreen === 'sem-exam-create' && masterConfig && examSetup ? (
            <SemExamCreatePage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              examSetup={examSetup}
              onExamSetupUpdated={handleExamSetupUpdated}
            />
          ) : activeScreen === 'sem-exam-assign' && masterConfig && examSetup ? (
            <SemExamAssignPage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              examSetup={examSetup}
              onExamSetupUpdated={handleExamSetupUpdated}
            />
          ) : activeScreen === 'sem-exam-code' && masterConfig && examSetup ? (
            <SemExamCodePage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              examSetup={examSetup}
              onExamSetupUpdated={handleExamSetupUpdated}
            />
          ) : activeScreen === 'sem-exam-grade' && masterConfig && examSetup ? (
            <SemExamGradePage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              examSetup={examSetup}
              onExamSetupUpdated={handleExamSetupUpdated}
            />
          ) : activeScreen === 'sem-ct-mapping' && masterConfig && examSetup ? (
            <SemCtMappingPage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              examSetup={examSetup}
              onExamSetupUpdated={handleExamSetupUpdated}
            />
          ) : activeScreen === 'sem-exam-configure' && masterConfig && examSetup ? (
            <SemExamConfigurePage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              examSetup={examSetup}
              onExamSetupUpdated={handleExamSetupUpdated}
            />
          ) : activeScreen === 'sem-mark-configure' &&
            masterConfig &&
            subjectsConfig &&
            examSetup ? (
            <SemMarkConfigurePage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              examSetup={examSetup}
              onExamSetupUpdated={handleExamSetupUpdated}
            />
          ) : (activeScreen === 'exam-setup' || activeScreen === 'ct-create') &&
            masterConfig &&
            examSetup ? (
            <ExamSetupManager
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              examSetup={examSetup}
              onExamSetupUpdated={handleExamSetupUpdated}
              onGoMarks={() =>
                navigateToScreen(activeScreen === 'ct-create' ? 'ct-mark-section' : 'sem-mark-input')
              }
              initialSubTab="terms"
              defaultExamType={activeScreen === 'ct-create' ? 'Class Test' : 'Half-Yearly'}
            />
          ) : activeScreen === 'sem-mark-input' &&
            masterConfig &&
            subjectsConfig &&
            examSetup ? (
            <SemMarkInputPage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              examSetup={examSetup}
              students={students}
            />
          ) : (activeScreen === 'exam-marks' || activeScreen === 'ct-mark-section') &&
            masterConfig &&
            subjectsConfig &&
            examSetup ? (
            <ExamMarksManager
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              examSetup={examSetup}
              students={students}
              onGoSetup={() =>
                navigateToScreen(
                  activeScreen === 'ct-mark-section' ? 'ct-create' : 'sem-exam-create'
                )
              }
              onGoReports={() =>
                navigateToScreen(
                  activeScreen === 'ct-mark-section' ? 'ct-tabulation' : 'sem-rep-tabulation'
                )
              }
              onGoEnroll={() => navigateToScreen('stu-enrollment')}
              examTypeFilter={activeScreen === 'ct-mark-section' ? 'Class Test' : 'all'}
            />
          ) : (activeScreen === 'exam-reports' ||
              activeScreen === 'ct-tabulation' ||
              activeScreen === 'ct-marksheet-section' ||
              activeScreen === 'sem-rep-tabulation' ||
              activeScreen === 'sem-rep-marksheet') &&
            masterConfig &&
            examSetup ? (
            <ExamReportsManager
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              examSetup={examSetup}
              students={students}
              onGoMarks={() =>
                navigateToScreen(
                  activeScreen.startsWith('ct-') ? 'ct-mark-section' : 'sem-mark-input'
                )
              }
              examTypeFilter={
                activeScreen.startsWith('ct-')
                  ? 'Class Test'
                  : activeScreen.startsWith('sem-')
                    ? 'semester'
                    : 'all'
              }
              defaultFocus={
                activeScreen === 'ct-marksheet-section' || activeScreen === 'sem-rep-marksheet'
                  ? 'marksheet'
                  : 'tabulation'
              }
            />
          ) : activeScreen === 'sem-exam-date' && masterConfig && examSetup ? (
            <SemExamDatePage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              examSetup={examSetup}
              onExamSetupUpdated={handleExamSetupUpdated}
            />
          ) : activeScreen === 'sem-manual-att' && masterConfig && examSetup ? (
            <SemManualAttPage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              examSetup={examSetup}
              students={students}
              onExamSetupUpdated={handleExamSetupUpdated}
            />
          ) : activeScreen === 'sem-grace-mark' &&
            masterConfig &&
            subjectsConfig &&
            examSetup ? (
            <SemGraceMarkPage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              examSetup={examSetup}
              onExamSetupUpdated={handleExamSetupUpdated}
            />
          ) : (activeScreen === 'ct-assign' ||
              activeScreen === 'sem-add-attendance' ||
              activeScreen === 'sem-add-cocurricular') &&
            masterConfig &&
            subjectsConfig &&
            examSetup ? (
            <ExamSettingsSuite
              screen={activeScreen as ExamSettingScreen}
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              examSetup={examSetup}
              students={students}
              onExamSetupUpdated={handleExamSetupUpdated}
            />
          ) : activeScreen === 'sem-mark-process' &&
            masterConfig &&
            subjectsConfig &&
            examSetup ? (
            <SemMarkProcessPage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              examSetup={examSetup}
              students={students}
            />
          ) : activeScreen === 'sem-result-process' &&
            masterConfig &&
            subjectsConfig &&
            examSetup ? (
            <SemResultProcessPage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              examSetup={examSetup}
              students={students}
            />
          ) : activeScreen === 'sem-merit-process' &&
            masterConfig &&
            subjectsConfig &&
            examSetup ? (
            <SemMeritProcessPage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              examSetup={examSetup}
              students={students}
            />
          ) : activeScreen === 'sem-rep-blank-markinput' &&
            masterConfig &&
            subjectsConfig &&
            examSetup ? (
            <SemBlankMarkSheetPage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              examSetup={examSetup}
              students={students}
            />
          ) : activeScreen === 'sem-rep-unassigned' &&
            masterConfig &&
            subjectsConfig &&
            examSetup ? (
            <SemUnassignedMarksPage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              examSetup={examSetup}
              students={students}
            />
          ) : activeScreen === 'sem-rep-passfail' &&
            masterConfig &&
            subjectsConfig &&
            examSetup ? (
            <SemPassFailInfoPage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              examSetup={examSetup}
              students={students}
            />
          ) : activeScreen === 'sem-rep-grading' &&
            masterConfig &&
            subjectsConfig &&
            examSetup ? (
            <SemGradingInfoPage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              examSetup={examSetup}
              students={students}
            />
          ) : activeScreen === 'sem-rep-merit-list' &&
            masterConfig &&
            subjectsConfig &&
            examSetup ? (
            <SemMeritListPage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              examSetup={examSetup}
              students={students}
            />
          ) : activeScreen === 'sem-rep-result-info' &&
            masterConfig &&
            subjectsConfig &&
            examSetup ? (
            <SemResultInfoPage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              examSetup={examSetup}
              students={students}
            />
          ) : activeScreen === 'sem-rep-fail-list' &&
            masterConfig &&
            subjectsConfig &&
            examSetup ? (
            <SemFailListPage
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              examSetup={examSetup}
              students={students}
            />
          ) : (activeScreen === 'ct-list-section' ||
              activeScreen === 'comb-create' ||
              activeScreen === 'comb-assign' ||
              activeScreen === 'comb-config' ||
              activeScreen === 'comb-result-process' ||
              activeScreen === 'comb-merit-process' ||
              activeScreen === 'comb-rep-merit-list' ||
              activeScreen === 'comb-rep-fail-list' ||
              activeScreen === 'comb-rep-tabulation' ||
              activeScreen === 'comb-rep-marksheet') &&
            masterConfig &&
            subjectsConfig &&
            examSetup ? (
            <ExamProcessAndReportsSuite
              screen={activeScreen as ExamProcessReportScreen}
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('exams') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              subjectsConfig={subjectsConfig}
              examSetup={examSetup}
              students={students}
              onExamSetupUpdated={handleExamSetupUpdated}
              onGoMarks={() =>
                navigateToScreen(
                  activeScreen === 'ct-list-section' ? 'ct-mark-section' : 'sem-mark-input'
                )
              }
            />
          ) : (activeScreen === 'fee-setup' ||
              activeScreen === 'fee-collect' ||
              activeScreen === 'fee-startup' ||
              activeScreen === 'fee-mapping' ||
              activeScreen === 'fee-waiver' ||
              activeScreen === 'fee-quick-collect' ||
              activeScreen === 'fee-delete-collection') &&
            masterConfig &&
            feeConfig ? (
            <FeesManager
              mode={
                activeScreen === 'fee-collect' ||
                activeScreen === 'fee-quick-collect' ||
                activeScreen === 'fee-delete-collection'
                  ? 'fee-collect'
                  : 'fee-setup'
              }
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('fees') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              feeConfig={feeConfig}
              students={students}
              onFeeConfigUpdated={handleFeeConfigUpdated}
              onInstituteStatsUpdated={(nextStats) => onInstitutePatched({ stats: nextStats })}
              onSmsBalancesUpdated={(masking, nonMasking) =>
                onInstitutePatched({
                  smsBalanceMasking: masking,
                  smsBalanceNonMasking: nonMasking,
                })
              }
              onGoCollect={() => navigateToScreen('fee-quick-collect')}
              onGoSetup={() => navigateToScreen('fee-mapping')}
              onGoEnroll={() => navigateToScreen('stu-enrollment')}
              initialSetupTab={
                activeScreen === 'fee-startup'
                  ? 'heads'
                  : activeScreen === 'fee-waiver'
                    ? 'waivers'
                    : 'mappings'
              }
              initialCollectTab={
                activeScreen === 'fee-delete-collection' ? 'receipts' : 'roster'
              }
            />
          ) : (activeScreen === 'fee-amount-setup' ||
              activeScreen === 'fee-date-setup' ||
              activeScreen === 'fee-remove-head' ||
              activeScreen === 'fee-remove-subhead' ||
              activeScreen === 'fee-rep-ratio' ||
              activeScreen === 'fee-rep-headwise' ||
              activeScreen === 'fee-rep-portfolio' ||
              activeScreen === 'fee-rep-paid' ||
              activeScreen === 'fee-rep-unpaid' ||
              activeScreen === 'fee-rep-waiver' ||
              activeScreen === 'fee-rep-remove' ||
              activeScreen === 'fee-rep-online') &&
            masterConfig &&
            feeConfig ? (
            <FeesReferenceSuite
              screen={activeScreen as FeesReferenceScreen}
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('fees') === 'edit'}
              masterConfig={masterConfig}
              mappingsConfig={mappingsConfig}
              feeConfig={feeConfig}
              students={students}
              onFeeConfigUpdated={handleFeeConfigUpdated}
            />
          ) : (activeScreen === 'op-link-manage' ||
              activeScreen === 'op-fee-config' ||
              activeScreen === 'op-rep-transaction') &&
            feeConfig ? (
            <OpenPaymentSuite
              screen={activeScreen as OpenPaymentScreen}
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('fees') === 'edit'}
              feeConfig={feeConfig}
              generalConfig={masterConfig?.generalConfig}
              onFeeConfigUpdated={handleFeeConfigUpdated}
            />
          ) : (activeScreen === 'acc-voucher' ||
              activeScreen === 'acc-reports' ||
              activeScreen === 'acc-v-payment' ||
              activeScreen === 'acc-v-receipt' ||
              activeScreen === 'acc-v-transfer' ||
              activeScreen === 'acc-rep-balance' ||
              activeScreen === 'acc-rep-income' ||
              activeScreen === 'acc-rep-cashflow') &&
            masterConfig &&
            accountsSetup ? (
            <AccountsManager
              mode={
                activeScreen === 'acc-reports' ||
                activeScreen === 'acc-rep-balance' ||
                activeScreen === 'acc-rep-income' ||
                activeScreen === 'acc-rep-cashflow'
                  ? 'acc-reports'
                  : 'acc-voucher'
              }
              institute={institute}
              currentUid={currentUid}
              canEdit={getModulePerm('accounts') === 'edit'}
              masterConfig={masterConfig}
              accountsSetup={accountsSetup}
              onAccountsSetupUpdated={setAccountsSetup}
              onGoReports={() => navigateToScreen('acc-rep-balance')}
              onGoVouchers={() => navigateToScreen('acc-v-payment')}
              initialVoucherType={
                activeScreen === 'acc-v-payment'
                  ? 'Expense'
                  : activeScreen === 'acc-v-transfer'
                    ? 'Fund Transfer'
                    : activeScreen === 'acc-v-receipt'
                      ? 'Income'
                      : undefined
              }
              initialReportSection={
                activeScreen === 'acc-rep-balance'
                  ? 'balance'
                  : activeScreen === 'acc-rep-income'
                    ? 'income'
                    : activeScreen === 'acc-rep-cashflow'
                      ? 'cashflow'
                      : 'all'
              }
            />
          ) : (activeScreen === 'acc-v-contra' ||
              activeScreen === 'acc-v-journal' ||
              activeScreen === 'acc-v-delete' ||
              activeScreen === 'acc-rep-trial' ||
              activeScreen === 'acc-rep-book' ||
              activeScreen === 'acc-tx-voucher' ||
              activeScreen === 'acc-tx-user' ||
              activeScreen === 'acc-tx-transfer') &&
            masterConfig &&
            accountsSetup ? (
            <AccountsReferenceSuite
              screen={activeScreen as AccountsReferenceScreen}
              institute={institute}
              currentUid={currentUid}
              currentUserLabel={currentDisplayName || currentEmail}
              canEdit={getModulePerm('accounts') === 'edit'}
              masterConfig={masterConfig}
              accountsSetup={accountsSetup}
              members={members}
            />
          ) : (activeScreen === 'routine-manage' ||
              activeScreen === 'rt-create-class' ||
              activeScreen === 'rt-create-exam' ||
              activeScreen === 'layout-cards' ||
              activeScreen === 'ly-template-config' ||
              activeScreen === 'ly-student-id' ||
              activeScreen === 'ly-admit-card' ||
              activeScreen === 'ly-tc' ||
              activeScreen === 'ly-testimonial') &&
            masterConfig &&
            subjectsConfig &&
            examSetup &&
            routineConfig &&
            layoutConfig ? (
            <RoutineAndLayoutManager
              mode={
                activeScreen === 'routine-manage' ||
                activeScreen === 'rt-create-class' ||
                activeScreen === 'rt-create-exam'
                  ? 'routine-manage'
                  : 'layout-cards'
              }
              initialRoutineTab={activeScreen === 'rt-create-exam' ? 'exam' : 'class'}
              initialLayoutTab={
                activeScreen === 'ly-template-config'
                  ? 'settings'
                  : activeScreen === 'ly-admit-card'
                    ? 'admit'
                    : activeScreen === 'ly-tc' || activeScreen === 'ly-testimonial'
                      ? 'certificate'
                      : 'id-card'
              }
              initialCertType={activeScreen === 'ly-testimonial' ? 'testimonial' : 'tc'}
              institute={institute}
              currentUid={currentUid}
              canEdit={
                activeScreen === 'routine-manage' ||
                activeScreen === 'rt-create-class' ||
                activeScreen === 'rt-create-exam'
                  ? isAdminOrSupport ||
                    getModulePerm('exams') === 'edit' ||
                    getModulePerm('settings') === 'edit'
                  : isAdminOrSupport || getModulePerm('students') === 'edit'
              }
              masterConfig={masterConfig}
              subjectsConfig={subjectsConfig}
              examSetup={examSetup}
              staff={staff}
              students={students}
              routineConfig={routineConfig}
              layoutConfig={layoutConfig}
              onRoutineUpdated={setRoutineConfig}
              onLayoutUpdated={setLayoutConfig}
              onGoEnroll={() => navigateToScreen('stu-enrollment')}
            />
          ) : (activeScreen === 'msg-sms' ||
              activeScreen === 'msg-send-notification' ||
              activeScreen === 'msg-send-person' ||
              activeScreen === 'adm-online' ||
              activeScreen === 'adm-config' ||
              activeScreen === 'adm-admit-student') &&
            masterConfig &&
            smsConfig &&
            admissionConfig ? (
            <SmsAndAdmissionManager
              mode={
                activeScreen === 'adm-online' ||
                activeScreen === 'adm-config' ||
                activeScreen === 'adm-admit-student'
                  ? 'adm-online'
                  : 'msg-sms'
              }
              initialSmsTab="compose"
              initialAudienceType={
                activeScreen === 'msg-send-person' ? 'manual' : 'all-students'
              }
              initialAdmTab={activeScreen === 'adm-config' ? 'settings' : 'queue'}
              institute={institute}
              currentUid={currentUid}
              canEdit={isAdminOrSupport || getModulePerm('students') === 'edit'}
              masterConfig={masterConfig}
              students={students}
              staff={staff}
              smsConfig={smsConfig}
              admissionConfig={admissionConfig}
              onSmsConfigUpdated={setSmsConfig}
              onSmsBalancesUpdated={(masking, nonMasking) =>
                onInstitutePatched({
                  smsBalanceMasking: masking,
                  smsBalanceNonMasking: nonMasking,
                })
              }
              onAdmissionConfigUpdated={setAdmissionConfig}
              onStudentsEnrolled={handleStudentsUpdated}
            />
          ) : (activeScreen === 'rt-rep-student' ||
              activeScreen === 'rt-rep-hr' ||
              activeScreen === 'rt-rep-exam' ||
              activeScreen === 'ly-hr-id' ||
              activeScreen === 'ly-seat-card' ||
              activeScreen === 'msg-tpl-general' ||
              activeScreen === 'msg-tpl-custom' ||
              activeScreen === 'msg-phonebook' ||
              activeScreen === 'msg-purchase-sms' ||
              activeScreen === 'msg-rep-sent' ||
              activeScreen === 'msg-rep-purchase') &&
            masterConfig &&
            examSetup &&
            routineConfig &&
            layoutConfig &&
            smsConfig ? (
            <UtilitiesReferenceSuite
              mode={activeScreen as UtilitiesReferenceMode}
              institute={institute}
              currentUid={currentUid}
              canEdit={isAdminOrSupport || getModulePerm('students') === 'edit'}
              masterConfig={masterConfig}
              examSetup={examSetup}
              students={students}
              staff={staff}
              routineConfig={routineConfig}
              layoutConfig={layoutConfig}
              smsConfig={smsConfig}
              onSmsConfigUpdated={setSmsConfig}
              onNavigate={navigateToScreen}
            />
          ) : activeScreen === 'portal-users' ||
            activeScreen === 'um-create-role' ||
            activeScreen === 'um-create-user' ? (
            <PortalUsersAndRoles
              initialTab={activeScreen === 'um-create-role' ? 'matrix' : 'users'}
              institute={institute}
              currentUid={currentUid}
              canManageUsers={isAdminOrSupport}
              members={members}
              loadingMembers={loadingMembers}
              rolePermissions={rolePermissions}
              onMembersReload={loadMembers}
              onPermissionsUpdated={(next) => {
                permSnapshotRef.current = next;
                setRolePermissions(next);
              }}
            />
          ) : (activeScreen === 'um-auto-enroll' ||
              activeScreen === 'adm-link-manage' ||
              activeScreen === 'adm-subject-mapping' ||
              activeScreen === 'adm-fee-config' ||
              activeScreen === 'adm-exam-marks' ||
              activeScreen === 'adm-rep-fund' ||
              activeScreen === 'adm-rep-applicant-info' ||
              activeScreen === 'adm-rep-register' ||
              activeScreen === 'adm-rep-collection' ||
              activeScreen === 'adm-rep-subject' ||
              activeScreen === 'help-support' ||
              activeScreen === 'help-billing' ||
              activeScreen === 'help-token') &&
            masterConfig &&
            subjectsConfig &&
            admissionConfig ? (
            <AdminReferenceSuite
              mode={activeScreen as AdminReferenceMode}
              institute={institute}
              currentUid={currentUid}
              currentUserLabel={resolvedDisplayName}
              canManageUsers={isAdminOrSupport}
              canEditAdmission={isAdminOrSupport || getModulePerm('students') === 'edit'}
              masterConfig={masterConfig}
              subjectsConfig={subjectsConfig}
              staff={staff}
              students={students}
              members={members}
              admissionConfig={admissionConfig}
              onAdmissionConfigUpdated={setAdmissionConfig}
              onNavigate={navigateToScreen}
            />
          ) : activeScreen === 'view-profile' ? (
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 max-w-2xl space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
                <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                  {resolvedProfilePhotoUrl ? (
                    <img
                      src={resolvedProfilePhotoUrl}
                      alt={resolvedDisplayName}
                      referrerPolicy="no-referrer"
                      className="w-14 h-14 sm:w-16 sm:h-16 rounded-full object-cover border border-blue-200 bg-white shrink-0"
                    />
                  ) : (
                    <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-blue-50 border border-blue-200 text-[#1e40af] font-bold text-lg sm:text-xl flex items-center justify-center shrink-0">
                      {resolvedInitials}
                    </div>
                  )}
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-slate-900 truncate">
                      {resolvedDisplayName}
                    </h2>
                    <div className="text-xs text-slate-500 truncate mt-0.5">{currentEmail}</div>
                    <div className="mt-1 inline-flex items-center px-2 py-0.5 text-[11px] font-semibold bg-blue-50 text-[#2563eb] border border-blue-200 rounded capitalize">
                      {isSupportMode
                        ? tx('Super Admin (Support)', 'সুপার অ্যাডমিন (সহায়তা)')
                        : matchedHrStaff?.designation || currentRole}
                    </div>
                  </div>
                </div>
                {canViewScreen('hr-staff') && (
                  <button
                    type="button"
                    onClick={() => navigateToScreen('hr-staff')}
                    className="w-full sm:w-auto px-3.5 py-2 min-h-[40px] text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg whitespace-nowrap"
                  >
                    {tx('Manage in HR Profile', 'HR প্রোফাইলে আপডেট করুন')}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">{tx('Institute', 'প্রতিষ্ঠান')}</div>
                  <div className="font-semibold text-slate-900 mt-1">{institute.name}</div>
                  <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                    {tx('ID:', 'আইডি:')} {institute.code}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">{tx('HR Employee Record', 'HR প্রোফাইল তথ্য')}</div>
                  {matchedHrStaff ? (
                    <>
                      <div className="font-semibold text-slate-900 mt-1">
                        {matchedHrStaff.designation} · {matchedHrStaff.department}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                        {matchedHrStaff.employeeCode} · {matchedHrStaff.phone || tx('No phone', 'ফোন নেই')}
                      </div>
                    </>
                  ) : (
                    <div className="text-slate-600 mt-1">
                      {tx(
                        'Photo & designation sync automatically when linked to an HR Staff profile.',
                        'HR স্টাফ প্রোফাইলের সাথে যুক্ত করলে ছবি ও পদবি স্বয়ংক্রিয়ভাবে দেখাবে।'
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : activeScreen === 'help-subscription' ? (
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 max-w-2xl space-y-5">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-[#2563eb]" />
                <h2 className="text-sm font-bold text-slate-900">
                  {tx('Subscription & Package Info', 'সাবস্ক্রিপশন ও প্যাকেজের তথ্য')}
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 text-xs">
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">{tx('Active Plan', 'চালু প্যাকেজ')}</div>
                  <div className="font-bold text-slate-900 text-sm mt-1">{institute.planName}</div>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">{tx('Valid Until', 'মেয়াদ শেষ')}</div>
                  <div className="font-mono-num font-bold text-slate-900 text-sm mt-1">
                    {institute.subscriptionExpiresAt}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">{tx('Student Quota', 'শিক্ষার্থী সীমা')}</div>
                  <div className="font-mono-num font-bold text-slate-900 text-sm mt-1">
                    {institute.studentLimit}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">{tx('SMS Credits', 'এসএমএস ব্যালেন্স')}</div>
                  <div className="font-mono-num font-bold text-slate-900 text-sm mt-1">
                    {institute.smsBalanceMasking} M · {institute.smsBalanceNonMasking} NM
                  </div>
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-700 mb-2">
                  {tx('Enabled Modules', 'চালু থাকা মডিউলসমূহ')}
                </div>
                <div className="flex flex-wrap gap-2">
                  {ALL_PORTAL_MODULES.filter((m) => institute.enabledModules.includes(m.id)).map(
                    (m) => (
                      <span
                        key={m.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs bg-blue-50 border border-blue-200 text-blue-900 rounded-md"
                      >
                        <Shield className="w-3 h-3 text-[#2563eb]" />
                        <span>{tx(m.label, MODULE_LABEL_BN[m.id] || m.label)}</span>
                      </span>
                    )
                  )}
                </div>
              </div>
            </div>
          ) : configError && activeScreen !== 'coming-soon' ? (
            <div className="bg-white border border-rose-200 rounded-xl p-8 max-w-xl mx-auto text-center space-y-3">
              <h2 className="text-base font-bold text-slate-900">
                {tx('Unable to load module data', 'মডিউল ডেটা লোড করা যায়নি')}
              </h2>
              <p className="text-xs text-slate-600">{configError}</p>
              <button
                type="button"
                onClick={() => void loadWorkspaceData(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{tx('Retry Loading', 'পুনরায় লোড করুন')}</span>
              </button>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-xl mx-auto text-center">
              <div className="w-11 h-11 rounded-xl bg-blue-50 text-[#2563eb] flex items-center justify-center mx-auto mb-3">
                <Layers className="w-5 h-5" />
              </div>
              <h2 className="text-base font-bold text-slate-900">
                {comingSoonLabel.label || screenTitleMap[activeScreen]}
              </h2>
              <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                {tx(
                  `This module is enabled for ${institute.name} and scheduled for ${comingSoonLabel.phase || 'upcoming release'}. Your Master Settings (Class Mapping, Subjects, and Calendar) are already configured and ready to power it.`,
                  `এই মডিউলটি ${institute.name}-এর জন্য সক্রিয় করা আছে। মাস্টার সেটিংস থেকে শ্রেণি, বিষয় ও ক্যালেন্ডার সাজানো থাকলে এটি সরাসরি কাজ করবে।`
                )}
              </p>
              <button
                type="button"
                onClick={() => navigateToScreen('ms-class-mapping')}
                className="mt-5 px-4 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
              >
                {tx('Go to Master Settings', 'মাস্টার সেটিংসে যান')}
              </button>
            </div>
          )}
            </div>
          )}
          </Suspense>
        </main>
      </div>

      {/* Change Password Modal */}
      <AnimatePresence>
        {changePasswordOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
            onClick={closeOverlaysWithHistory}
          >
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.97 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="bg-white border border-slate-200 rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-4 sm:p-6 space-y-4 shadow-lg"
              onClick={(e) => e.stopPropagation()}
            >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#2563eb]" />
                <h2 className="text-sm font-bold text-slate-900">
                  {tx('Change Password', 'পাসওয়ার্ড পরিবর্তন')}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeOverlaysWithHistory}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
                aria-label={tx('Close', 'বন্ধ করুন')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-slate-500">{tx('Signed-in Account', 'লগইনকৃত অ্যাকাউন্ট')}</div>
                <div className="font-semibold text-slate-900 mt-0.5">{resolvedDisplayName}</div>
                <div className="text-[11px] text-slate-500 font-mono-num">{currentEmail}</div>
              </div>

              {isSupportMode || currentRole === 'superadmin' ? (
                <p>
                  {tx(
                    'You are signed in with your Super Admin Google account. To reset this institute’s login credentials, exit to Super Admin Console and click Reset Keys.',
                    'আপনি সুপার অ্যাডমিন গুগল অ্যাকাউন্ট দিয়ে লগইন করেছেন। প্রতিষ্ঠানের লগইন পাসওয়ার্ড পরিবর্তন করতে সুপার অ্যাডমিন কনসোল ব্যবহার করুন।'
                  )}
                </p>
              ) : currentRole === 'admin' ? (
                <p>
                  {tx(
                    'Institute Admin login credentials are controlled by the Super Admin for security. You can issue or reset teacher, accountant, and staff passwords from Administration → Portal Users.',
                    'নিরাপত্তার স্বার্থে প্রতিষ্ঠান অ্যাডমিনের পাসওয়ার্ড সুপার অ্যাডমিনের মাধ্যমে পরিবর্তন করা হয়। তবে শিক্ষক, হিসাবরক্ষক ও স্টাফদের পাসওয়ার্ড Administration → Portal Users থেকে পরিবর্তন করতে পারবেন।'
                  )}
                </p>
              ) : (
                <p>
                  {tx(
                    'Your portal credentials are managed by your Institute Admin. Please contact your Institute Admin to reset or update your password.',
                    'আপনার পোর্টাল পাসওয়ার্ড প্রতিষ্ঠানের অ্যাডমিনের নিয়ন্ত্রণে রয়েছে। পাসওয়ার্ড পরিবর্তন করতে প্রতিষ্ঠানের অ্যাডমিনের সাথে যোগাযোগ করুন।'
                  )}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              {canViewScreen('portal-users') && (
                <button
                  type="button"
                  onClick={() => {
                    navigateToScreen('portal-users');
                  }}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-lg"
                >
                  {tx('Open Portal Users', 'পোর্টাল ইউজার খুলুন')}
                </button>
              )}
              <button
                type="button"
                onClick={closeOverlaysWithHistory}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                {tx('Close', 'বন্ধ করুন')}
              </button>
            </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile Bottom Quick Navigation (hidden on desktop lg+) */}
      <nav
        aria-label={tx('Quick mobile navigation', 'মোবাইল দ্রুত মেনু')}
        className="lg:hidden print:hidden fixed bottom-0 left-0 right-0 z-30 h-14 pb-safe bg-white/95 backdrop-blur-md border-t border-slate-200 flex items-center justify-around px-1"
      >
        <button
          type="button"
          onClick={() => navigateToScreen('home')}
          className={`flex-1 flex flex-col items-center justify-center min-h-[44px] text-[10px] font-semibold transition-colors ${
            activeScreen === 'home' ? 'text-[#1d4ed8]' : 'text-slate-500'
          }`}
        >
          <Home className="w-4 h-4 mb-0.5" />
          <span className="truncate">{tx('Home', 'হোম')}</span>
        </button>

        {canViewScreen('dashboard') && (
          <button
            type="button"
            onClick={() => navigateToScreen('dashboard')}
            className={`flex-1 flex flex-col items-center justify-center min-h-[44px] text-[10px] font-semibold transition-colors ${
              activeScreen === 'dashboard' ? 'text-[#1d4ed8]' : 'text-slate-500'
            }`}
          >
            <LayoutGrid className="w-4 h-4 mb-0.5" />
            <span className="truncate">{tx('Dashboard', 'ড্যাশবোর্ড')}</span>
          </button>
        )}

        {canViewScreen('stu-rep-list') && (
          <button
            type="button"
            onClick={() => navigateToScreen('stu-rep-list')}
            className={`flex-1 flex flex-col items-center justify-center min-h-[44px] text-[10px] font-semibold transition-colors ${
              activeScreen.startsWith('stu-') && !activeScreen.startsWith('att-')
                ? 'text-[#1d4ed8]'
                : 'text-slate-500'
            }`}
          >
            <Users className="w-4 h-4 mb-0.5" />
            <span className="truncate">{tx('Students', 'শিক্ষার্থী')}</span>
          </button>
        )}

        {canViewScreen('att-take') && (
          <button
            type="button"
            onClick={() => navigateToScreen('att-take')}
            className={`flex-1 flex flex-col items-center justify-center min-h-[44px] text-[10px] font-semibold transition-colors ${
              activeScreen.startsWith('att-') ? 'text-[#1d4ed8]' : 'text-slate-500'
            }`}
          >
            <CalendarCheck className="w-4 h-4 mb-0.5" />
            <span className="truncate">{tx('Attendance', 'হাজিরা')}</span>
          </button>
        )}

        {canViewScreen('fee-quick-collect') && (
          <button
            type="button"
            onClick={() => navigateToScreen('fee-quick-collect')}
            className={`flex-1 flex flex-col items-center justify-center min-h-[44px] text-[10px] font-semibold transition-colors ${
              activeScreen.startsWith('fee-') ? 'text-[#1d4ed8]' : 'text-slate-500'
            }`}
          >
            <CreditCard className="w-4 h-4 mb-0.5" />
            <span className="truncate">{tx('Fees', 'ফি')}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          className="flex-1 flex flex-col items-center justify-center min-h-[44px] text-[10px] font-semibold text-slate-600"
        >
          <Menu className="w-4 h-4 mb-0.5" />
          <span className="truncate">{tx('Menu', 'মেনু')}</span>
        </button>
      </nav>
    </div>
  );
};
