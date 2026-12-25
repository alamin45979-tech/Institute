export type InstituteType = 'School' | 'High School' | 'College' | 'Madrasah' | 'Combined';

export type InstituteStatus = 'active' | 'suspended';

export type MemberRole = 'admin' | 'teacher' | 'accountant' | 'staff';

export type PortalModuleId =
  | 'dashboard'
  | 'students'
  | 'hr'
  | 'exams'
  | 'fees'
  | 'accounts'
  | 'routine'
  | 'layout'
  | 'messages'
  | 'admission'
  | 'settings';

export interface InstituteStats {
  totalStudents: number;
  activeStudents: number;
  maleStudents: number;
  femaleStudents: number;
  otherStudents: number;
  totalStaff: number;
  activeExams: number;
  feeCollectedMonth: number;
  feeDueTotal: number;
}

export interface Institute {
  id: string;
  code: string;
  name: string;
  nameBn?: string;
  district?: string;
  upazila?: string;
  instituteType: InstituteType;
  address: string;
  email: string;
  phone: string;
  principalName: string;
  logoInitials: string;
  logoDataUrl?: string;
  principalPhotoUrl?: string;
  status: InstituteStatus;
  planName: string;
  subscriptionExpiresAt: string;
  studentLimit: number;
  smsBalanceMasking: number;
  smsBalanceNonMasking: number;
  smsRate: number;
  portalUsername: string;
  enabledModules: PortalModuleId[];
  stats: InstituteStats;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InstituteClaim {
  claimId: string;
  instituteId: string;
  instituteName: string;
  username: string;
  role: MemberRole;
  active: boolean;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InstituteMember {
  uid: string;
  instituteId: string;
  email: string;
  displayName: string;
  username: string;
  role: MemberRole;
  claimId: string;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  activeInstituteId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GeneralConfigurationPayload {
  defaultSmsType: string;
  studentAttendanceType: string;
  hrAttendanceType: string;
  allowEditStudentBasicProfile: 'yes' | 'no';
  onlinePaymentMethod: string;
  enableFeesPaymentByWeb: 'yes' | 'no';
  duplicateRollAllow: 'yes' | 'no';
  allowBackdatedCollection: 'yes' | 'no';
  sendReceiptLinkWithPaidSms: 'yes' | 'no';
  realTimePresentSms: 'yes' | 'no';
  autoSmsInCollection: 'yes' | 'no';
  previousUnpaidFeeCheck: 'omit' | 'carry';
  quickCollectionReceiptType: string;
  paymentPortalReceiptType: string;
}

export interface AcademicMasterPayload {
  academicYears: string[];
  sessions: string[];
  departments: string[];
  classes: string[];
  shifts: string[];
  sections: string[];
  groups: string[];
  studentCategories?: string[];
  activeYear: string;
  generalConfig?: GeneralConfigurationPayload;
}

export interface ClassMappingRow {
  id: string;
  academicYear: string;
  session: string;
  department: string;
  className: string;
  shift: string;
  sections: string[];
  groups: string[];
  serial: number;
  active: boolean;
}

export interface ClassMappingsPayload {
  rows: ClassMappingRow[];
}

export interface SubjectItem {
  id: string;
  code: string;
  name: string;
  shortName?: string;
  department: string;
  subjectType: 'Compulsory' | 'Group' | 'Optional (4th)' | 'Practical';
  fullMarks: number;
  passMarks: number;
  active: boolean;
}

export interface PendingNewSubjectItem {
  id: string;
  code: string;
  name: string;
}

export interface SubjectConfigurationRow {
  id: string;
  academicYear: string;
  department: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  subjectType: SubjectItem['subjectType'];
  fullMarks: number;
  passMarks: number;
  serial: number;
  active: boolean;
}

export interface StudentFourthSubjectAssignment {
  id: string;
  academicYear: string;
  department: string;
  className: string;
  shift: string;
  section: string;
  group: string;
  studentId: string;
  studentCode: string;
  roll: string;
  studentName: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
}

export interface StudentIrregularSubjectAssignment {
  id: string;
  academicYear: string;
  department: string;
  className: string;
  shift: string;
  section: string;
  group: string;
  studentId: string;
  studentCode: string;
  roll: string;
  studentName: string;
  subjectIds: string[];
  subjectLabels: string[];
}

export interface SubjectsPayload {
  items: SubjectItem[];
  pendingNewSubjects?: PendingNewSubjectItem[];
  configurations?: SubjectConfigurationRow[];
  fourthSubjectAssignments?: StudentFourthSubjectAssignment[];
  irregularAssignments?: StudentIrregularSubjectAssignment[];
}

export interface CalendarHoliday {
  id: string;
  date: string;
  title: string;
  type: 'Public Holiday' | 'Custom Holiday' | 'Event';
}

export interface CalendarPayload {
  year: string;
  weekends: number[];
  holidays: CalendarHoliday[];
}

export interface StudentRegistryMeta {
  registryId: string;
  academicYear: string;
  department: string;
  className: string;
  count: number;
}

export interface StudentAttendanceTimeRule {
  id: string;
  shift: string;
  dayOfWeek: string; // 'All Days' | 'Sunday' | 'Monday' | ...
  inTime: string; // e.g. '09:00'
  lateAfter: string; // e.g. '09:15'
  outTime: string; // e.g. '15:00'
  absentAfter: string; // e.g. '10:30'
  active: boolean;
}

export interface StudentPromotionSnapshotItem {
  studentId: string;
  studentCode: string;
  studentName: string;
  prevAcademicYear: string;
  prevSession: string;
  prevDepartment: string;
  prevClassName: string;
  prevShift: string;
  prevSection: string;
  prevGroup: string;
  prevRoll: string;
  newRoll: string;
  meritPosition?: number;
  gpa?: string;
}

export interface StudentPromotionBatch {
  id: string;
  createdAt: string;
  mode: 'with-merit' | 'without-merit';
  fromSummary: string;
  toSummary: string;
  target: {
    academicYear: string;
    session: string;
    department: string;
    className: string;
    shift: string;
    section: string;
    group: string;
  };
  items: StudentPromotionSnapshotItem[];
  reverted?: boolean;
}

export interface StudentDeviceLogEntry {
  id: string;
  date: string;
  time: string;
  deviceUserId: string;
  studentId?: string;
  studentCode?: string;
  studentName?: string;
  className?: string;
  section?: string;
  punchType: 'IN' | 'OUT';
  deviceName: string;
  status: 'present' | 'late' | 'unmapped';
}

export interface StudentIndexPayload {
  registries: StudentRegistryMeta[];
  attendanceTimeRules?: StudentAttendanceTimeRule[];
  promotionBatches?: StudentPromotionBatch[];
  deviceLogs?: StudentDeviceLogEntry[];
}

export type StudentGender = 'Male' | 'Female' | 'Other';
export type StudentReligion = 'Islam' | 'Hinduism' | 'Christianity' | 'Buddhism' | 'Other';
export type StudentCategory = 'General' | 'Scholarship' | 'Special' | 'Residential';

export interface StudentRecord {
  id: string;
  studentCode: string;
  roll: string;
  name: string;
  nameBn?: string;
  gender: StudentGender;
  religion: StudentReligion;
  category: StudentCategory;
  academicYear: string;
  session: string;
  department: string;
  className: string;
  shift: string;
  section: string;
  group: string;
  guardianName: string;
  guardianPhone: string;
  fatherName?: string;
  motherName?: string;
  bloodGroup?: string;
  birthRegNo?: string;
  presentAddress?: string;
  permanentAddress?: string;
  previousSchool?: string;
  email?: string;
  notes?: string;
  deviceId?: string;
  statusNote?: string;
  dateOfBirth: string;
  admissionDate: string;
  status: 'active' | 'inactive';
  photoUrl?: string;
  stipendId?: string;
  registrationNo?: string;
  fatherNameBn?: string;
  motherNameBn?: string;
  studentType?: string;
  residentialType?: string;
  maritalStatus?: string;
  studentMobile?: string;
  fatherPhotoUrl?: string;
  motherPhotoUrl?: string;
  guardianPhotoUrl?: string;
  fatherAddress?: string;
  fatherPhone?: string;
  fatherEmail?: string;
  fatherNid?: string;
  fatherProfession?: string;
  fatherEducation?: string;
  fatherIncome?: string;
  motherAddress?: string;
  motherPhone?: string;
  motherEmail?: string;
  motherNid?: string;
  motherProfession?: string;
  motherEducation?: string;
  motherIncome?: string;
  guardianRelationship?: string;
  guardianOccupation?: string;
  guardianEmail?: string;
  guardianNid?: string;
  guardianEducation?: string;
  guardianYearlyIncome?: string;
  guardianProperty?: string;
  presentDivision?: string;
  presentDistrict?: string;
  presentUpazila?: string;
  presentPostOffice?: string;
  presentPoliceStation?: string;
  presentPostCode?: string;
  permanentDivision?: string;
  permanentDistrict?: string;
  permanentUpazila?: string;
  permanentPostOffice?: string;
  permanentPoliceStation?: string;
  permanentPostCode?: string;
  nationality?: string;
  studentHeight?: string;
  studentWeight?: string;
  specialDisease?: string;
}

export interface StudentRegistryDoc {
  registryId: string;
  instituteId: string;
  academicYear: string;
  department: string;
  className: string;
  students: StudentRecord[];
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'leave';

export interface AttendanceSummaryCounts {
  present: number;
  absent: number;
  late: number;
  leave: number;
  total: number;
}

export interface AttendanceSheetDoc {
  sheetId: string;
  instituteId: string;
  date: string;
  attendanceMode: 'daily' | 'exam';
  academicYear: string;
  department: string;
  className: string;
  shift: string;
  section: string;
  records: Record<string, AttendanceStatus>;
  summary: AttendanceSummaryCounts;
  markedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AttendanceSheetIndexEntry {
  sheetId: string;
  date: string;
  mode: 'daily' | 'exam';
  department: string;
  className: string;
  shift: string;
  section: string;
  present: number;
  absent: number;
  late: number;
  leave: number;
  total: number;
}

export interface AttendanceDailyTotal {
  present: number;
  absent: number;
  late: number;
  leave: number;
  totalMarked: number;
}

export interface AttendanceSummaryDoc {
  monthId: string;
  instituteId: string;
  dailyTotals: Record<string, AttendanceDailyTotal>;
  sheetIndex: Record<string, AttendanceSheetIndexEntry>;
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LeaveTypeItem {
  id: string;
  name: string;
  maxDays: number;
}

export interface LeaveApplication {
  id: string;
  studentId: string;
  studentName: string;
  studentCode: string;
  department: string;
  className: string;
  section: string;
  leaveType: string;
  fromDate: string;
  toDate: string;
  reason: string;
  status: 'approved' | 'pending' | 'rejected';
}

export interface LeaveRecordDoc {
  yearId: string;
  instituteId: string;
  leaveTypes: LeaveTypeItem[];
  applications: LeaveApplication[];
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type StaffCategory = 'Teacher' | 'Admin Staff' | 'Accountant' | 'Support Staff';
export type StaffGender = 'Male' | 'Female' | 'Other';

export interface StaffMemberRecord {
  id: string;
  employeeCode: string;
  name: string;
  roleCategory: StaffCategory;
  designation: string;
  department: string;
  phone: string;
  email: string;
  gender: StaffGender;
  joiningDate: string;
  qualification: string;
  basicSalary: number;
  allowances: number;
  photoDataUrl?: string;
  deviceId?: string;
  statusNote?: string;
  shift?: string;
  bloodGroup?: string;
  nid?: string;
  address?: string;
  bankName?: string;
  bankAccountNo?: string;
  mobileBankingNo?: string;
  portalUsername?: string;
  status: 'active' | 'inactive';
}

export interface HrSettingsConfig {
  idPrefix: string;
  designations: string[];
  hrDepartments: string[];
  workingHoursPerDay: number;
  defaultShift: string;
}

export interface HrAttendanceTimeRule {
  id: string;
  shift: string;
  dayOfWeek: string;
  inTime: string;
  lateAfter: string;
  outTime: string;
  absentAfter: string;
  active: boolean;
}

export interface HrDeviceLogEntry {
  id: string;
  date: string;
  time: string;
  deviceUserId: string;
  staffId?: string;
  employeeCode?: string;
  staffName?: string;
  designation?: string;
  punchType: 'IN' | 'OUT';
  deviceName: string;
  status: 'present' | 'late' | 'unmapped';
}

export interface HrDirectoryPayload {
  staff: StaffMemberRecord[];
  hrSettings?: HrSettingsConfig;
  attendanceType?: 'Day Wise' | 'Shift Wise' | 'Biometric Auto' | 'Manual';
  attendanceNote?: string;
  attendanceTimeRules?: HrAttendanceTimeRule[];
  deviceLogs?: HrDeviceLogEntry[];
}

export interface ClassTeacherAssignment {
  id: string;
  academicYear: string;
  department: string;
  className: string;
  shift: string;
  section: string;
  staffId: string;
  staffName: string;
  employeeCode: string;
}

export interface SubjectTeacherAssignment {
  id: string;
  academicYear: string;
  department: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  staffId: string;
  staffName: string;
  employeeCode: string;
}

export interface HrAssignmentsPayload {
  classTeachers: ClassTeacherAssignment[];
  subjectTeachers: SubjectTeacherAssignment[];
}

export interface StaffAttendanceDoc {
  sheetId: string;
  instituteId: string;
  date: string;
  records: Record<string, AttendanceStatus>;
  summary: AttendanceSummaryCounts;
  markedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StaffLeaveApplication {
  id: string;
  staffId: string;
  staffName: string;
  employeeCode: string;
  designation: string;
  leaveType: string;
  fromDate: string;
  toDate: string;
  reason: string;
  status: 'approved' | 'pending' | 'rejected';
}

export interface StaffLeaveRecordDoc {
  yearId: string;
  instituteId: string;
  leaveTypes: LeaveTypeItem[];
  applications: StaffLeaveApplication[];
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PayrollEntry {
  staffId: string;
  employeeCode: string;
  name: string;
  designation: string;
  roleCategory: StaffCategory;
  basicSalary: number;
  allowances: number;
  bonus: number;
  deductions: number;
  netPay: number;
  status: 'paid' | 'pending';
  paidDate: string;
  paymentMethod: 'Cash' | 'Bank' | 'Mobile Banking';
  note: string;
}

export interface PayrollSheetDoc {
  monthId: string;
  instituteId: string;
  monthLabel: string;
  entries: PayrollEntry[];
  totalNetPay: number;
  totalPaid: number;
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PermissionModuleKey =
  | 'students'
  | 'attendance'
  | 'hr'
  | 'payroll'
  | 'exams'
  | 'fees'
  | 'accounts'
  | 'settings';

export type PermissionLevel = 'none' | 'view' | 'edit';

export type RolePermissionMatrix = Record<
  'teacher' | 'accountant' | 'staff',
  Record<PermissionModuleKey, PermissionLevel>
>;

export interface RolePermissionsPayload {
  matrix: RolePermissionMatrix;
}

export type GradingScale = 'gpa5' | 'cgpa4';

export interface GradeRuleItem {
  minPct: number;
  grade: string;
  point: number;
}

export type ExamType = 'Class Test' | 'Half-Yearly' | 'Annual / Final' | 'Pre-Test' | 'In-Course';

export interface ExamTermRecord {
  id: string;
  academicYear: string;
  department: string;
  title: string;
  examType: ExamType;
  startDate: string;
  endDate: string;
  passMode: 'total' | 'component';
  published: boolean;
  active: boolean;
  note?: string;
  serial?: number;
}

export interface ExamClassAssignment {
  id: string;
  examId: string;
  academicYear: string;
  department: string;
  className: string;
  shift: string;
  sections: string[];
  active: boolean;
  attendanceRequired?: boolean;
}

export interface ExamCodeItem {
  id: string;
  code: string;
  label: string;
  examType: ExamType;
  serial: number;
  active: boolean;
  academicYear?: string;
  department?: string;
  className?: string;
  markSource?: string;
}

export interface ExamGradeScaleRow {
  id: string;
  fromMark: string;
  toMark: string;
  gradePoint: string;
  grade: string;
  resultStatus: string;
  passFail: 'Pass' | 'Fail';
  comments: string;
}

export interface ExamGradeSetItem {
  id: string;
  academicYear: string;
  department: string;
  className: string;
  rows: ExamGradeScaleRow[];
}

export interface SemExamSettingItem {
  id: string;
  academicYear: string;
  department: string;
  className: string;
  examId: string;
  meritProcessType: string;
  resultViewFormat: string;
  meritPosition1: string;
  meritPosition2: string;
  attendanceCountFrom: string;
}

export interface SemMarkSettingItem {
  id: string;
  academicYear: string;
  department: string;
  className: string;
  examId: string;
  subjectIds: string[];
  examCodeIds: string[];
  overallPassRule: string;
  overallPassMarkPct: string;
  roundingMethod: string;
}

export interface ClassTestMappingItem {
  id: string;
  semesterExamId: string;
  className: string;
  classTestExamIds: string[];
  weightPct: number;
  countMode: 'best' | 'average' | 'sum';
  active: boolean;
}

export interface ExamGeneralConfigRule {
  examId: string;
  passMode: 'total' | 'component';
  roundingMode: 'round' | 'ceil' | 'floor' | 'none';
  fourthSubjectBonus: boolean;
  fourthSubjectMinGpa: number;
  includeAttendanceMark: boolean;
  includeCocurricular: boolean;
  published: boolean;
}

export interface ExamMarkConfigItem {
  id: string;
  examId: string;
  className: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  writtenMax: number;
  writtenPass: number;
  mcqMax: number;
  mcqPass: number;
  practicalMax: number;
  practicalPass: number;
  ctMax: number;
  fullMarks: number;
  passMarks: number;
  passMode: 'total' | 'component';
}

export interface ExamDateConfigItem {
  id: string;
  examId: string;
  className: string;
  startDate: string;
  endDate: string;
  publishDate: string;
  workingDays: number;
  remark: string;
  academicYear?: string;
  department?: string;
}

export interface ExamAdditionalAssessmentItem {
  id: string;
  examId: string;
  className: string;
  shift: string;
  section: string;
  kind: 'attendance' | 'cocurricular';
  maxMarks: number;
  records: Record<string, { score: number; grade?: string; note?: string }>;
}

export interface ExamManualAttendanceItem {
  id: string;
  examId: string;
  className: string;
  shift: string;
  section: string;
  totalWorkingDays: number;
  counts: Record<string, number>;
  academicYear?: string;
  department?: string;
}

export interface ExamGraceMarkConfig {
  id: string;
  examId: string;
  className: string;
  maxGracePerSubject: number;
  maxSubjectsForGrace: number;
  maxTotalGrace: number;
  active: boolean;
  academicYear?: string;
  department?: string;
  shift?: string;
  section?: string;
  subjectId?: string;
  subjectName?: string;
  subjectType?: string;
  graceMark?: number;
}

export interface CombinedExamWeightItem {
  examId: string;
  examTitle: string;
  weightPct: number;
}

export interface CombinedResultConfig {
  id: string;
  name: string;
  academicYear: string;
  department: string;
  className: string;
  examWeights: CombinedExamWeightItem[];
  passRule: 'all-pass' | 'combined-avg';
  published: boolean;
  active: boolean;
}

export interface CombinedStudentExamScore {
  examId: string;
  examTitle: string;
  weightPct: number;
  totalObtained: number;
  totalFull: number;
  weightedObtained: number;
  weightedFull: number;
  gpa: number;
  letterGrade: string;
  passed: boolean;
}

export interface CombinedStudentRow {
  studentId: string;
  studentCode: string;
  roll: string;
  name: string;
  group: string;
  examScores: CombinedStudentExamScore[];
  weightedTotal: number;
  weightedFull: number;
  percentage: number;
  gpa: number;
  letterGrade: string;
  passed: boolean;
  meritPosition: number;
  failedExams: string[];
}

export interface CombinedResultSnapshot {
  id: string;
  combinedId: string;
  combinedName: string;
  academicYear: string;
  department: string;
  className: string;
  shift: string;
  section: string;
  gradingScale: GradingScale;
  examWeights: CombinedExamWeightItem[];
  passRule: 'all-pass' | 'combined-avg';
  rows: CombinedStudentRow[];
  summary: ExamResultSummary;
  published: boolean;
  processedAt: string;
}

export interface ExamSetupPayload {
  gradingScale: GradingScale;
  gradeRules: GradeRuleItem[];
  exams: ExamTermRecord[];
  examAssignments?: ExamClassAssignment[];
  examCodes?: ExamCodeItem[];
  ctMappings?: ClassTestMappingItem[];
  examConfigs?: Record<string, ExamGeneralConfigRule>;
  markConfigs?: ExamMarkConfigItem[];
  examDateConfigs?: ExamDateConfigItem[];
  additionalAssessments?: ExamAdditionalAssessmentItem[];
  manualAttendanceCounts?: ExamManualAttendanceItem[];
  graceMarkConfigs?: ExamGraceMarkConfig[];
  combinedConfigs?: CombinedResultConfig[];
  combinedSnapshots?: CombinedResultSnapshot[];
  examGradeSets?: ExamGradeSetItem[];
  semExamSettings?: SemExamSettingItem[];
  semMarkSettings?: SemMarkSettingItem[];
}

export interface ExamStudentMarkEntry {
  written: number;
  mcq: number;
  practical: number;
  ctMark?: number;
  absent: boolean;
  total: number;
  percentage: number;
  grade: string;
  gpa: number;
  passed: boolean;
}

export interface ExamMarkSheetDoc {
  markSheetId: string;
  instituteId: string;
  examId: string;
  academicYear: string;
  department: string;
  className: string;
  shift: string;
  section: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  subjectType: 'Compulsory' | 'Group' | 'Optional (4th)' | 'Practical';
  fullMarks: number;
  passMarks: number;
  writtenMax: number;
  mcqMax: number;
  practicalMax: number;
  entries: Record<string, ExamStudentMarkEntry>;
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ExamResultSubjectCol {
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  subjectType: 'Compulsory' | 'Group' | 'Optional (4th)' | 'Practical';
  fullMarks: number;
  passMarks: number;
}

export interface ExamStudentSubjectBreakdown {
  written: number;
  mcq: number;
  practical: number;
  ctMark?: number;
  graceApplied?: number;
  fourthSubject?: boolean;
  total: number;
  fullMarks: number;
  grade: string;
  gpa: number;
  absent: boolean;
  passed: boolean;
}

export interface ExamStudentTabulationRow {
  studentId: string;
  studentCode: string;
  roll: string;
  name: string;
  group: string;
  subjects: Record<string, ExamStudentSubjectBreakdown>;
  totalObtained: number;
  totalFull: number;
  gpa: number;
  letterGrade: string;
  passed: boolean;
  meritPosition: number;
  attendanceScore?: number;
  cocurricularScore?: number;
  presentDays?: number;
  workingDays?: number;
}

export interface ExamResultSummary {
  totalAppeared: number;
  passedCount: number;
  failedCount: number;
  passRate: number;
  highestTotal: number;
}

export interface ExamResultDoc {
  resultId: string;
  instituteId: string;
  examId: string;
  examTitle: string;
  academicYear: string;
  department: string;
  className: string;
  shift: string;
  section: string;
  gradingScale: GradingScale;
  subjectColumns: ExamResultSubjectCol[];
  rows: ExamStudentTabulationRow[];
  summary: ExamResultSummary;
  published: boolean;
  processedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type FeeFrequency = 'Monthly' | 'One-Time' | 'Per-Exam';

export interface FeeHeadItem {
  id: string;
  name: string;
  frequency: FeeFrequency;
  active: boolean;
}

export interface FeeClassMappingItem {
  id: string;
  academicYear: string;
  department: string;
  className: string;
  feeHeadId: string;
  feeHeadName: string;
  amount: number;
  active: boolean;
}

export interface StudentFeeWaiverItem {
  id: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  department: string;
  className: string;
  feeHeadId: string;
  feeHeadName: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  reason: string;
  active: boolean;
}

export interface FeeSubHeadItem {
  id: string;
  feeHeadId: string;
  feeHeadName: string;
  name: string;
  defaultAmount: number;
  active: boolean;
}

export interface FeeDateSetupItem {
  id: string;
  academicYear: string;
  department: string;
  className: string;
  feeHeadId: string;
  feeHeadName: string;
  monthKey: string;
  startDate: string;
  dueDate: string;
  fineAmount: number;
}

export interface FeeRemovalLogItem {
  id: string;
  removedAt: string;
  kind: 'head' | 'subhead';
  academicYear: string;
  className: string;
  studentId?: string;
  studentCode?: string;
  studentName?: string;
  feeHeadId: string;
  feeHeadName: string;
  subHeadName?: string;
  monthKey?: string;
  amount: number;
  reason: string;
  removedByUid: string;
}

export interface OpenPaymentLinkItem {
  id: string;
  title: string;
  slug: string;
  category: string;
  description: string;
  allowCustomAmount: boolean;
  defaultAmount: number;
  expiresAt: string;
  active: boolean;
  createdAt: string;
}

export interface OpenPaymentFeeConfigItem {
  id: string;
  linkId: string;
  linkTitle: string;
  feeName: string;
  amount: number;
  mandatory: boolean;
  active: boolean;
}

export interface OpenPaymentTransactionItem {
  id: string;
  trxId: string;
  date: string;
  linkId: string;
  linkTitle: string;
  payerName: string;
  payerPhone: string;
  reference: string;
  amount: number;
  channel: 'bKash' | 'Nagad' | 'Rocket' | 'Card' | 'Bank' | 'Cash';
  status: 'paid' | 'pending' | 'failed';
  note: string;
}

export interface FeeConfigPayload {
  feeHeads: FeeHeadItem[];
  feeMappings: FeeClassMappingItem[];
  waivers: StudentFeeWaiverItem[];
  feeSubHeads?: FeeSubHeadItem[];
  feeDateSetups?: FeeDateSetupItem[];
  feeRemovalLogs?: FeeRemovalLogItem[];
  openPaymentLinks?: OpenPaymentLinkItem[];
  openPaymentFees?: OpenPaymentFeeConfigItem[];
  openPaymentTransactions?: OpenPaymentTransactionItem[];
}

export interface FeeReceiptLineItem {
  feeHeadId: string;
  feeHeadName: string;
  baseAmount: number;
  waiverAmount: number;
  netAmount: number;
  paidAmount: number;
}

export type FeePaymentMethod = 'Cash' | 'Bank' | 'Mobile Banking';

export interface FeeReceiptRecord {
  id: string;
  receiptNo: string;
  date: string;
  monthKey: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  roll: string;
  department: string;
  className: string;
  shift: string;
  section: string;
  items: FeeReceiptLineItem[];
  totalBase: number;
  totalWaiver: number;
  totalPaid: number;
  paymentMethod: FeePaymentMethod;
  note: string;
  collectedByUid: string;
}

export interface FeeLedgerDoc {
  ledgerId: string;
  instituteId: string;
  academicYear: string;
  department: string;
  className: string;
  receipts: FeeReceiptRecord[];
  totalCollectedYear: number;
  monthTotals: Record<string, number>;
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AccountHeadType = 'Income' | 'Expense';

export interface AccountHeadItem {
  id: string;
  code: string;
  name: string;
  type: AccountHeadType;
  active: boolean;
}

export interface AccountsSetupPayload {
  heads: AccountHeadItem[];
  openingCashBalance: number;
  openingBankBalance: number;
}

export type VoucherType = 'Income' | 'Expense' | 'Fund Transfer';
export type AccountPaymentMode = 'Cash' | 'Bank' | 'Mobile Banking';

export type VoucherSubType = 'Payment' | 'Receipt' | 'Contra' | 'Journal' | 'Fund Transfer';

export interface AccountVoucherRecord {
  id: string;
  voucherNo: string;
  date: string;
  voucherType: VoucherType;
  subType?: VoucherSubType;
  accountHeadId: string;
  accountHeadName: string;
  debitAccount?: string;
  creditAccount?: string;
  paymentMode: AccountPaymentMode;
  toMode: string;
  amount: number;
  description: string;
  reference: string;
  createdByUid: string;
  createdByName?: string;
}

export interface AccountLedgerDoc {
  monthId: string;
  instituteId: string;
  monthLabel: string;
  vouchers: AccountVoucherRecord[];
  totalIncome: number;
  totalExpense: number;
  netBalance: number;
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassRoutineSlot {
  id: string;
  academicYear: string;
  department: string;
  className: string;
  shift: string;
  section: string;
  dayOfWeek: string;
  startTime: string;
  endTime: string;
  subjectName: string;
  subjectCode: string;
  teacherName: string;
  roomNo: string;
}

export interface ExamRoutineSlot {
  id: string;
  examId: string;
  examTitle: string;
  academicYear: string;
  department: string;
  className: string;
  date: string;
  startTime: string;
  endTime: string;
  subjectName: string;
  subjectCode: string;
  roomNo: string;
  invigilatorName: string;
}

export interface RoutineConfigPayload {
  classSlots: ClassRoutineSlot[];
  examSlots: ExamRoutineSlot[];
}

export interface LayoutConfigPayload {
  motto: string;
  principalTitle: string;
  controllerTitle: string;
  validYearText: string;
  tcHeaderNote: string;
}

export interface SmsTemplateItem {
  id: string;
  title: string;
  body: string;
  category?: 'general' | 'custom';
}

export interface SmsPhoneBookEntry {
  id: string;
  name: string;
  phone: string;
  group: string;
  note: string;
}

export interface SmsPurchaseRecord {
  id: string;
  date: string;
  channel: 'masking' | 'non-masking';
  quantity: number;
  rate: number;
  totalAmount: number;
  paymentMethod: string;
  trxRef: string;
  status: 'pending' | 'approved';
  note: string;
}

export interface SmsConfigPayload {
  templates: SmsTemplateItem[];
  phoneBook?: SmsPhoneBookEntry[];
  purchaseHistory?: SmsPurchaseRecord[];
}

export interface SmsLogEntry {
  id: string;
  date: string;
  channel: 'masking' | 'non-masking';
  audienceLabel: string;
  recipientCount: number;
  smsParts: number;
  creditsUsed: number;
  message: string;
  recipientsPreview: string[];
  status: 'Queued';
  sentByUid: string;
}

export interface SmsLogDoc {
  yearId: string;
  instituteId: string;
  logs: SmsLogEntry[];
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdmissionSubjectMapItem {
  id: string;
  className: string;
  group: string;
  subjects: string[];
  fullMarks: number;
  passMarks: number;
}

export interface AdmissionClassFeeItem {
  className: string;
  formFee: number;
  admissionFee: number;
  active: boolean;
}

export interface AdmissionLinkItem {
  id: string;
  title: string;
  slug: string;
  academicYear: string;
  targetClass: string;
  active: boolean;
  createdDate: string;
}

export interface SupportTicketItem {
  id: string;
  tokenNo: string;
  date: string;
  subject: string;
  category: string;
  priority: 'Normal' | 'High' | 'Urgent';
  description: string;
  status: 'Open' | 'In Progress' | 'Resolved';
  submittedBy: string;
}

export interface AdmissionConfigPayload {
  admissionOpen: boolean;
  academicYear: string;
  applicationFee: number;
  notice: string;
  openClasses: string[];
  links?: AdmissionLinkItem[];
  subjectMappings?: AdmissionSubjectMapItem[];
  classFees?: AdmissionClassFeeItem[];
  supportTickets?: SupportTicketItem[];
}

export interface AdmissionApplication {
  id: string;
  trackingId: string;
  appliedDate: string;
  academicYear: string;
  department: string;
  className: string;
  shift: string;
  group: string;
  studentName: string;
  gender: StudentGender;
  religion: StudentReligion;
  dateOfBirth: string;
  guardianName: string;
  guardianPhone: string;
  previousSchool: string;
  address: string;
  status: 'pending' | 'approved' | 'enrolled' | 'rejected';
  enrolledStudentCode: string;
  examMark?: number;
  examResult?: 'Passed' | 'Failed' | 'Pending';
  feePaid?: number;
  paymentStatus?: 'Paid' | 'Unpaid';
  paymentRef?: string;
}

export interface AdmissionRecordDoc {
  yearId: string;
  instituteId: string;
  applications: AdmissionApplication[];
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AcademicConfigDoc<T> {
  instituteId: string;
  configType:
    | 'master'
    | 'mappings'
    | 'subjects'
    | 'calendar'
    | 'studentIndex'
    | 'hrDirectory'
    | 'hrAssignments'
    | 'rolePermissions'
    | 'examSetup'
    | 'feeConfig'
    | 'accountsSetup'
    | 'routineConfig'
    | 'layoutConfig'
    | 'smsConfig'
    | 'admissionConfig';
  payload: T;
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ScreenId =
  | 'home'
  | 'dashboard'
  | 'ms-class-mapping'
  | 'ms-academic-calendar'
  | 'ms-institute-profile'
  | 'ms-startup'
  | 'ms-subjects'
  | 'ms-subject-configure'
  | 'ms-fourth-subject-assign'
  | 'ms-irregular-assign'
  | 'ms-irregular-update'
  | 'ms-general-config'
  | 'stu-enrollment'
  | 'stu-excel'
  | 'stu-update-basic'
  | 'stu-update-academic'
  | 'stu-update-id'
  | 'stu-update-other'
  | 'stu-update-status'
  | 'stu-promo-merit'
  | 'stu-promo-without'
  | 'stu-promo-pushback'
  | 'stu-rep-total'
  | 'stu-rep-gender'
  | 'stu-rep-religion'
  | 'stu-rep-list'
  | 'stu-directory'
  | 'stu-promotion'
  | 'att-time-day'
  | 'att-id-map'
  | 'att-take'
  | 'att-take-exam'
  | 'att-leave-type'
  | 'att-leave'
  | 'att-blank-daily'
  | 'att-blank-exam'
  | 'att-rep-student'
  | 'att-rep-section'
  | 'att-rep-sheet'
  | 'att-rep-leave'
  | 'att-device-log'
  | 'att-reports'
  | 'hr-staff'
  | 'hr-assign'
  | 'hr-att'
  | 'hr-payroll'
  | 'hr-settings'
  | 'hr-enrollment-form'
  | 'hr-excel-form'
  | 'hr-profile'
  | 'hr-status'
  | 'hr-subject-teacher'
  | 'hr-account-mapping'
  | 'hr-class-teacher'
  | 'hr-assigned-subjects'
  | 'hr-teacher-list'
  | 'hr-att-type'
  | 'hr-att-time-setup'
  | 'hr-att-id-mapping'
  | 'hr-take-attendance'
  | 'hr-leave-type'
  | 'hr-leave-manage'
  | 'hr-att-record'
  | 'hr-leave-info'
  | 'hr-device-log'
  | 'exam-setup'
  | 'exam-marks'
  | 'exam-reports'
  | 'ct-create'
  | 'ct-assign'
  | 'ct-mark-section'
  | 'ct-list-section'
  | 'ct-tabulation'
  | 'ct-marksheet-section'
  | 'sem-exam-create'
  | 'sem-exam-assign'
  | 'sem-exam-code'
  | 'sem-exam-grade'
  | 'sem-ct-mapping'
  | 'sem-exam-configure'
  | 'sem-mark-configure'
  | 'sem-add-attendance'
  | 'sem-add-cocurricular'
  | 'sem-exam-date'
  | 'sem-manual-att'
  | 'sem-grace-mark'
  | 'sem-mark-input'
  | 'sem-mark-process'
  | 'sem-result-process'
  | 'sem-merit-process'
  | 'sem-rep-blank-markinput'
  | 'sem-rep-unassigned'
  | 'sem-rep-passfail'
  | 'sem-rep-grading'
  | 'sem-rep-merit-list'
  | 'sem-rep-result-info'
  | 'sem-rep-fail-list'
  | 'sem-rep-tabulation'
  | 'sem-rep-marksheet'
  | 'comb-create'
  | 'comb-assign'
  | 'comb-config'
  | 'comb-result-process'
  | 'comb-merit-process'
  | 'comb-rep-merit-list'
  | 'comb-rep-fail-list'
  | 'comb-rep-tabulation'
  | 'comb-rep-marksheet'
  | 'fee-setup'
  | 'fee-collect'
  | 'fee-startup'
  | 'fee-mapping'
  | 'fee-amount-setup'
  | 'fee-date-setup'
  | 'fee-remove-head'
  | 'fee-remove-subhead'
  | 'fee-waiver'
  | 'fee-quick-collect'
  | 'fee-rep-ratio'
  | 'fee-rep-headwise'
  | 'fee-rep-portfolio'
  | 'fee-rep-paid'
  | 'fee-rep-unpaid'
  | 'fee-rep-waiver'
  | 'fee-rep-remove'
  | 'fee-rep-online'
  | 'fee-delete-collection'
  | 'op-link-manage'
  | 'op-fee-config'
  | 'op-rep-transaction'
  | 'acc-voucher'
  | 'acc-reports'
  | 'acc-v-payment'
  | 'acc-v-receipt'
  | 'acc-v-contra'
  | 'acc-v-journal'
  | 'acc-v-transfer'
  | 'acc-v-delete'
  | 'acc-rep-balance'
  | 'acc-rep-trial'
  | 'acc-rep-income'
  | 'acc-rep-book'
  | 'acc-rep-cashflow'
  | 'acc-tx-voucher'
  | 'acc-tx-user'
  | 'acc-tx-transfer'
  | 'routine-manage'
  | 'rt-create-class'
  | 'rt-create-exam'
  | 'rt-rep-student'
  | 'rt-rep-hr'
  | 'rt-rep-exam'
  | 'layout-cards'
  | 'ly-template-config'
  | 'ly-student-id'
  | 'ly-hr-id'
  | 'ly-admit-card'
  | 'ly-seat-card'
  | 'ly-tc'
  | 'ly-testimonial'
  | 'msg-sms'
  | 'msg-tpl-general'
  | 'msg-tpl-custom'
  | 'msg-phonebook'
  | 'msg-purchase-sms'
  | 'msg-send-notification'
  | 'msg-send-person'
  | 'msg-rep-sent'
  | 'msg-rep-purchase'
  | 'adm-online'
  | 'adm-link-manage'
  | 'adm-subject-mapping'
  | 'adm-fee-config'
  | 'adm-config'
  | 'adm-admit-student'
  | 'adm-exam-marks'
  | 'adm-rep-fund'
  | 'adm-rep-applicant-info'
  | 'adm-rep-register'
  | 'adm-rep-collection'
  | 'adm-rep-subject'
  | 'portal-users'
  | 'um-create-role'
  | 'um-create-user'
  | 'um-auto-enroll'
  | 'view-profile'
  | 'help-support'
  | 'help-subscription'
  | 'help-billing'
  | 'help-token'
  | 'coming-soon';

export interface SidebarNavItem {
  id: string;
  label: string;
  screen: ScreenId;
  moduleId: PortalModuleId;
  phaseLabel?: string;
  children?: SidebarNavItem[];
}

export interface SidebarNavGroup {
  id: string;
  label: string;
  moduleId: PortalModuleId;
  children: SidebarNavItem[];
}

export interface SidebarSection {
  title: string;
  groups: SidebarNavGroup[];
}

export interface PlatformLandingConfig {
  id: 'landing';
  portalTitle: string;
  portalSubtitle: string;
  welcomeBadgeText: string;
  productByLabel: string;
  companyName: string;
  copyrightText: string;
  portalLogoDataUrl: string;
  companyLogoDataUrl: string;
  phone: string;
  whatsapp: string;
  email: string;
  facebookUrl: string;
  youtubeUrl: string;
  linkedinUrl: string;
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdminCredentialVault {
  instituteId: string;
  portalUsername: string;
  portalPassword: string;
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicLinkFeeItem {
  id: string;
  feeName: string;
  amount: number;
  mandatory: boolean;
}

export interface PublicLinkDoc {
  slug: string;
  kind: 'admission' | 'open_payment';
  instituteId: string;
  instituteName: string;
  instituteNameBn?: string;
  instituteCode: string;
  instituteLogoDataUrl?: string;
  title: string;
  description?: string;
  academicYear?: string;
  targetClass?: string;
  category?: string;
  defaultAmount?: number;
  allowCustomAmount?: boolean;
  expiresAt?: string;
  applicationFee?: number;
  availableClasses?: string[];
  departments?: string[];
  shifts?: string[];
  groups?: string[];
  feeItems?: PublicLinkFeeItem[];
  active: boolean;
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicSubmissionDoc {
  id: string;
  instituteId: string;
  linkSlug: string;
  linkTitle: string;
  kind: 'admission' | 'open_payment';
  status: 'new' | 'imported' | 'rejected';
  submittedAt: string;
  submitterUid: string;
  payload: Record<string, string | number | boolean>;
  createdAt?: unknown;
  updatedAt?: unknown;
}
